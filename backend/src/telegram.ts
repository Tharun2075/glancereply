// GramJS adapter (BUILD-SPEC §7). Docs: https://gram.js.org/ , https://core.telegram.org/api
// Text is read only for opted-in chats and kept in memory.
import { Api, TelegramClient } from 'telegram';
import { NewMessage, type NewMessageEvent } from 'telegram/events/index.js';
import { returnBigInt } from 'telegram/Helpers.js';
import { LogLevel } from 'telegram/extensions/Logger.js';
import { StringSession } from 'telegram/sessions/index.js';
import { log } from './log.js';
import { getSecret } from './secrets.js';
import type { InboxChat, MsgState, TgInbox, TgSender } from './types.js';

/** Numeric id → BigInt peer; "me" or a username stays a string. */
export function toPeer(peer: string) {
  return /^-?\d+$/.test(peer) ? returnBigInt(peer) : peer;
}

/** "emoticon:count" (custom emoji → "c<documentId>:count"), sorted, comma-joined. */
export function reactionsKey(m: Api.Message): string {
  const results = m.reactions?.results ?? [];
  const parts: string[] = [];
  for (const r of results) {
    const re = r.reaction;
    let key: string;
    if (re instanceof Api.ReactionEmoji) key = re.emoticon;
    else if (re instanceof Api.ReactionCustomEmoji) key = `c${re.documentId.toString()}`;
    else key = re.className;
    parts.push(`${key}:${r.count}`);
  }
  return parts.sort().join(',');
}

export function toMsgState(m: Api.Message): MsgState {
  return {
    id: m.id,
    out: !!m.out,
    editDate: m.editDate ?? null,
    replyToMsgId: m.replyTo instanceof Api.MessageReplyHeader ? (m.replyTo.replyToMsgId ?? null) : null,
    reactionsKey: reactionsKey(m),
  };
}

export class GramTelegram implements TgSender, TgInbox {
  constructor(readonly client: TelegramClient) {}

  /** Reads secrets, connects, refuses to start unless authorized, warms the entity cache. */
  static async connect(): Promise<GramTelegram> {
    const api = await getSecret('telegram-api', 'owner');
    const session = await getSecret('telegram-gramjs', 'owner');
    if (!api || !session) throw new Error('telegram secrets missing (telegram-api owner / telegram-gramjs owner)');
    const sep = api.indexOf(':');
    const apiId = Number(api.slice(0, sep));
    const apiHash = api.slice(sep + 1);
    if (!Number.isInteger(apiId) || !apiHash) throw new Error('telegram-api owner has a bad format');
    const client = new TelegramClient(new StringSession(session), apiId, apiHash, { connectionRetries: 3 });
    client.setLogLevel(LogLevel.ERROR);
    await client.connect();
    if (!(await client.checkAuthorization())) {
      await client.disconnect();
      throw new Error('telegram session not authorized');
    }
    const tg = new GramTelegram(client);
    const t0 = Date.now();
    const dialogs = await client.getDialogs({ limit: 100 });
    log('tg_ready', { dialogs: dialogs.length, ms: Date.now() - t0 });
    return tg;
  }

  async close(): Promise<void> {
    await this.client.destroy();
  }

  async sendText(peer: string, text: string): Promise<number> {
    const m = await this.client.sendMessage(toPeer(peer), { message: text });
    return m.id;
  }

  async getMessage(peer: string, msgId: number): Promise<MsgState | null> {
    const res = await this.client.getMessages(toPeer(peer), { ids: [msgId] });
    const m = res[0];
    return m instanceof Api.Message ? toMsgState(m) : null;
  }

  async getMessagesAfter(peer: string, msgId: number): Promise<MsgState[]> {
    const res = await this.client.getMessages(toPeer(peer), { minId: msgId, limit: 50 });
    return res.filter((m): m is Api.Message => m instanceof Api.Message && m.id > msgId).map(toMsgState);
  }

  async deleteMessages(peer: string, ids: number[], revoke: true): Promise<void> {
    await this.client.deleteMessages(toPeer(peer), ids, { revoke });
  }

  async unreadChats(optIn: string[]): Promise<InboxChat[]> {
    const allowed = new Set(optIn);
    const dialogs = await this.client.getDialogs({ limit: 100 });
    const out: InboxChat[] = [];
    for (const d of dialogs) {
      const chatId = d.id?.toString();
      if (!chatId || !allowed.has(chatId) || d.unreadCount <= 0) continue;
      const res = await this.client.getMessages(toPeer(chatId), { limit: Math.min(d.unreadCount, 10) });
      const messages = res
        .filter((m): m is Api.Message => m instanceof Api.Message && !m.out && !!m.message)
        .map((m) => ({ msgId: m.id, text: m.message, date: m.date }))
        .sort((a, b) => a.msgId - b.msgId);
      if (!messages.length) continue;
      out.push({ chatId, sender: d.title || d.name || chatId, unread: d.unreadCount, messages });
    }
    return out;
  }

  onIncoming(cb: (chatId: string) => void): void {
    this.client.addEventHandler((ev: NewMessageEvent) => {
      const id = ev.message.chatId?.toString();
      if (id && !ev.message.out) cb(id);
    }, new NewMessage({ incoming: true }));
  }
}
