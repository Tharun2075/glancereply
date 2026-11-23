// Send queue: 5 s cancel window, then send; 60 s take-back with compare-and-set (BUILD-SPEC §10).
// Home-made: no library does Telegram undo-send with CAS. BullMQ rejected (needs Redis, would persist text).
import { randomUUID } from 'node:crypto';
import type {
  CancelResult,
  MsgState,
  SendPublic,
  TakebackReason,
  TakebackResult,
  TgSender,
} from './types.js';
import { log, logError } from './log.js';

export const HINTS: Record<TakebackReason, string> = {
  edited: 'Edited on phone - open on phone',
  replied: 'They already replied - open on phone',
  reacted: 'They reacted - open on phone',
  gone: 'Already gone',
  expired: 'Take-back window passed',
  not_sent: 'Not sent yet - cancel instead',
  unknown: 'Unknown send',
};

export interface SendQueueOpts {
  cancelWindowMs: number;
  takebackWindowMs: number;
  now?: () => number;
  onChange?: (state: SendPublic) => void;
}

interface Entry {
  pub: SendPublic;
  text: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  snapshot: MsgState | null;
  takeback: Promise<TakebackResult> | null;
}

function refuse(reasons: TakebackReason[], state?: SendPublic): TakebackResult {
  const [first, ...also] = reasons;
  return { ok: false, reason: first, also, hint: HINTS[first], ...(state ? { state: { ...state } } : {}) };
}

export class SendQueue {
  private entries = new Map<string, Entry>();
  private now: () => number;

  constructor(private tg: TgSender, private opts: SendQueueOpts) {
    this.now = opts.now ?? Date.now;
  }

  send(chatId: string, text: string): SendPublic {
    if (!chatId) throw new Error('send: missing chatId');
    if (!text || !text.trim()) throw new Error('send: empty text');
    const sendId = randomUUID();
    const entry: Entry = {
      pub: {
        sendId,
        chatId,
        state: 'queued',
        msgId: null,
        sendAt: this.now() + this.opts.cancelWindowMs,
        takebackUntil: null,
      },
      text,
      timer: null,
      snapshot: null,
      takeback: null,
    };
    entry.timer = setTimeout(() => void this.fire(entry), this.opts.cancelWindowMs);
    this.entries.set(sendId, entry);
    log('send_queued', { sendId, chatId });
    this.emit(entry);
    return { ...entry.pub };
  }

  get(sendId: string): SendPublic | null {
    const e = this.entries.get(sendId);
    return e ? { ...e.pub } : null;
  }

  /** For tests: true if any entry still holds text. */
  holdsText(sendId: string): boolean {
    return this.entries.get(sendId)?.text != null;
  }

  cancel(sendId: string): CancelResult {
    const e = this.entries.get(sendId);
    if (!e) return { ok: false, state: null };
    if (e.pub.state !== 'queued') return { ok: false, state: { ...e.pub } };
    if (e.timer) clearTimeout(e.timer);
    e.timer = null;
    e.text = null;
    e.pub.state = 'cancelled';
    log('send_cancelled', { sendId });
    this.emit(e);
    return { ok: true, state: { ...e.pub } };
  }

  takeback(sendId: string): Promise<TakebackResult> {
    const e = this.entries.get(sendId);
    if (!e) return Promise.resolve(refuse(['unknown']));
    if (e.takeback) return e.takeback;
    if (e.pub.state !== 'sent') {
      return Promise.resolve(refuse([e.pub.state === 'taken_back' ? 'gone' : 'not_sent'], e.pub));
    }
    if (e.pub.takebackUntil === null || this.now() > e.pub.takebackUntil) {
      return Promise.resolve(refuse(['expired'], e.pub));
    }
    const p = this.runTakeback(e).finally(() => {
      e.takeback = null;
    });
    e.takeback = p;
    return p;
  }

  private async runTakeback(e: Entry): Promise<TakebackResult> {
    const { chatId, sendId } = e.pub;
    const msgId = e.pub.msgId as number;
    const snap = e.snapshot as MsgState;
    const cur = await this.tg.getMessage(chatId, msgId);
    if (!cur) {
      log('takeback_refused', { sendId, reason: 'gone' });
      return refuse(['gone'], e.pub);
    }
    const reasons: TakebackReason[] = [];
    if ((cur.editDate ?? null) !== (snap.editDate ?? null)) reasons.push('edited');
    const after = await this.tg.getMessagesAfter(chatId, msgId);
    if (after.some((m) => m.id > msgId && (!m.out || m.replyToMsgId === msgId))) reasons.push('replied');
    if (cur.reactionsKey !== snap.reactionsKey) reasons.push('reacted');
    if (e.pub.takebackUntil === null || this.now() > e.pub.takebackUntil) reasons.push('expired');
    if (reasons.length) {
      log('takeback_refused', { sendId, reason: reasons[0], also: reasons.slice(1) });
      return refuse(reasons, e.pub);
    }
    await this.tg.deleteMessages(chatId, [msgId], true);
    e.pub.state = 'taken_back';
    log('takeback_done', { sendId, msgId });
    this.emit(e);
    return { ok: true, state: { ...e.pub } };
  }

  private async fire(e: Entry): Promise<void> {
    e.timer = null;
    if (e.pub.state !== 'queued') return;
    const text = e.text as string;
    e.text = null; // dropped from memory as soon as it goes out
    e.pub.state = 'sending';
    this.emit(e);
    const t0 = this.now();
    try {
      const msgId = await this.tg.sendText(e.pub.chatId, text);
      e.pub.msgId = msgId;
      e.pub.state = 'sent';
      e.pub.takebackUntil = this.now() + this.opts.takebackWindowMs;
      // a message we just sent has no edit and no reactions yet
      e.snapshot = { id: msgId, out: true, editDate: null, replyToMsgId: null, reactionsKey: '' };
      log('send_sent', { sendId: e.pub.sendId, msgId, ms: this.now() - t0 });
    } catch (err) {
      e.pub.state = 'failed';
      logError('send_failed', err, { sendId: e.pub.sendId });
    }
    this.emit(e);
  }

  private emit(e: Entry): void {
    try {
      this.opts.onChange?.({ ...e.pub });
    } catch {
      /* listener errors never break the queue */
    }
  }
}
