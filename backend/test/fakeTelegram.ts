// In-memory Telegram for unit tests (nock cannot fake MTProto).
import type { InboxChat, MsgState, TgInbox, TgSender } from '../src/types.js';

interface FakeMsg {
  id: number;
  out: boolean;
  text: string;
  date: number;
  editDate: number | null;
  replyToMsgId: number | null;
  reactions: Record<string, number>;
}

export class FakeTelegram implements TgSender, TgInbox {
  chats = new Map<string, { sender: string; unread: number; msgs: FakeMsg[] }>();
  calls = { send: 0, getMessage: 0, getMessagesAfter: 0, delete: 0, unreadChats: 0 };
  deleteDelayMs = 0;
  failNextRead = false;
  failSend = false;
  sentTexts: { peer: string; text: string }[] = [];
  private nextId = 100;
  private listeners: ((chatId: string) => void)[] = [];

  private chat(peer: string) {
    let c = this.chats.get(peer);
    if (!c) {
      c = { sender: `Chat ${peer}`, unread: 0, msgs: [] };
      this.chats.set(peer, c);
    }
    return c;
  }

  private find(peer: string, id: number): FakeMsg | undefined {
    return this.chats.get(peer)?.msgs.find((m) => m.id === id);
  }

  private state(m: FakeMsg): MsgState {
    const reactionsKey = Object.entries(m.reactions)
      .filter(([, n]) => n > 0)
      .map(([e, n]) => `${e}:${n}`)
      .sort()
      .join(',');
    return { id: m.id, out: m.out, editDate: m.editDate, replyToMsgId: m.replyToMsgId, reactionsKey };
  }

  // helpers
  setSender(peer: string, sender: string): void {
    this.chat(peer).sender = sender;
  }
  incoming(peer: string, text: string, replyTo: number | null = null): number {
    const c = this.chat(peer);
    const id = this.nextId++;
    c.msgs.push({ id, out: false, text, date: id, editDate: null, replyToMsgId: replyTo, reactions: {} });
    c.unread++;
    for (const l of this.listeners) l(peer);
    return id;
  }
  outgoing(peer: string, text: string, replyTo: number | null = null): number {
    const id = this.nextId++;
    this.chat(peer).msgs.push({ id, out: true, text, date: id, editDate: null, replyToMsgId: replyTo, reactions: {} });
    return id;
  }
  edit(peer: string, id: number): void {
    const m = this.find(peer, id);
    if (m) m.editDate = (m.editDate ?? 0) + 1000;
  }
  react(peer: string, id: number, emo = '👍'): void {
    const m = this.find(peer, id);
    if (m) m.reactions[emo] = (m.reactions[emo] ?? 0) + 1;
  }
  remove(peer: string, id: number): void {
    const c = this.chats.get(peer);
    if (c) c.msgs = c.msgs.filter((m) => m.id !== id);
  }
  exists(peer: string, id: number): boolean {
    return !!this.find(peer, id);
  }

  // TgSender
  async sendText(peer: string, text: string): Promise<number> {
    this.calls.send++;
    if (this.failSend) throw new Error('FAKE_SEND_FAILED');
    this.sentTexts.push({ peer, text });
    return this.outgoing(peer, text);
  }
  async getMessage(peer: string, msgId: number): Promise<MsgState | null> {
    this.calls.getMessage++;
    if (this.failNextRead) {
      this.failNextRead = false;
      throw new Error('FAKE_READ_FAILED');
    }
    const m = this.find(peer, msgId);
    return m ? this.state(m) : null;
  }
  async getMessagesAfter(peer: string, msgId: number): Promise<MsgState[]> {
    this.calls.getMessagesAfter++;
    return (this.chats.get(peer)?.msgs ?? []).filter((m) => m.id > msgId).map((m) => this.state(m));
  }
  async deleteMessages(peer: string, ids: number[], _revoke: true): Promise<void> {
    this.calls.delete++;
    if (this.deleteDelayMs) await new Promise((r) => setTimeout(r, this.deleteDelayMs));
    for (const id of ids) this.remove(peer, id);
  }

  // TgInbox
  async unreadChats(optIn: string[]): Promise<InboxChat[]> {
    this.calls.unreadChats++;
    const out: InboxChat[] = [];
    for (const [chatId, c] of this.chats) {
      if (!optIn.includes(chatId) || c.unread <= 0) continue;
      const msgs = c.msgs.filter((m) => !m.out && m.text).slice(-Math.min(c.unread, 10));
      out.push({ chatId, sender: c.sender, unread: c.unread, messages: msgs.map((m) => ({ msgId: m.id, text: m.text, date: m.date })) });
    }
    return out;
  }
  onIncoming(cb: (chatId: string) => void): void {
    this.listeners.push(cb);
  }
}
