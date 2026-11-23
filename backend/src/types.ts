// Shared shapes for the GlanceReply backend (BUILD-SPEC §6).
// Message bodies live in memory only; never written to disk or logs.

/** Snapshot of one Telegram message used by the take-back compare-and-set. */
export interface MsgState {
  id: number;
  out: boolean;
  editDate: number | null;
  replyToMsgId: number | null;
  /** "emoticon:count" pairs, sorted, comma-joined; "" when none. */
  reactionsKey: string;
}

export interface InboxMessage {
  msgId: number;
  text: string;
  /** unix seconds */
  date: number;
}

export interface InboxChat {
  chatId: string;
  sender: string;
  unread: number;
  /** oldest first */
  messages: InboxMessage[];
}

export type SendState = 'queued' | 'sending' | 'sent' | 'taken_back' | 'cancelled' | 'failed';

/** Public view of a send. Never includes the text. */
export interface SendPublic {
  sendId: string;
  chatId: string;
  state: SendState;
  msgId: number | null;
  /** epoch ms when the send fires (end of cancel window) */
  sendAt: number;
  /** epoch ms when take-back closes; null until sent */
  takebackUntil: number | null;
}

export type TakebackReason = 'edited' | 'replied' | 'reacted' | 'gone' | 'expired' | 'not_sent' | 'unknown';

export type TakebackResult =
  | { ok: true; state: SendPublic }
  | { ok: false; reason: TakebackReason; also: TakebackReason[]; hint: string; state?: SendPublic };

export type CancelResult = { ok: true; state: SendPublic } | { ok: false; state: SendPublic | null };

/** Telegram write side; faked in tests (nock cannot fake MTProto). */
export interface TgSender {
  /** Sends text, returns the new message id. */
  sendText(peer: string, text: string): Promise<number>;
  /** null when the message is gone. */
  getMessage(peer: string, msgId: number): Promise<MsgState | null>;
  /** Messages in the chat with id > msgId (both directions). */
  getMessagesAfter(peer: string, msgId: number): Promise<MsgState[]>;
  /** Delete for both sides. */
  deleteMessages(peer: string, ids: number[], revoke: true): Promise<void>;
}

/** Telegram read side. */
export interface TgInbox {
  /** Unread chats among the opt-in list only. */
  unreadChats(optIn: string[]): Promise<InboxChat[]>;
  /** Called with the chat id only (no text). */
  onIncoming(cb: (chatId: string) => void): void;
}

export interface Draft {
  text: string;
  check: boolean;
  aiGenerated: boolean;
}

export interface Card {
  chatId: string;
  msgId: number;
  sender: string;
  gist: string;
  reasons: string[];
  drafts: Draft[];
}

export interface RankedChat {
  index: number;
  score: number;
  reasons: string[];
}

export interface Config {
  optInChats: string[];
  port: number;
  host: string;
  cancelWindowMs: number;
  takebackWindowMs: number;
}
