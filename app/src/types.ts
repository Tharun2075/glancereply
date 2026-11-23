// Shapes copied from BUILD-SPEC §5/§6 (no backend code imported).

export interface Draft {
  text: string
  /** true when the draft adds money, time, date or a commitment */
  check: boolean
  /** false for the canned fallback drafts */
  ai: boolean
}

export interface Card {
  chatId: string
  msgId: number
  sender: string
  gist: string
  reasons: string[]
  drafts: Draft[]
}

export type SendStateName = 'queued' | 'sending' | 'sent' | 'taken_back' | 'cancelled' | 'failed'

export interface SendPublic {
  sendId: string
  chatId: string
  state: SendStateName
  msgId: number | null
  /** epoch ms, null when absent */
  sendAt: number | null
  takebackUntil: number | null
}

export type CardResult =
  | { kind: 'card'; card: Card }
  | { kind: 'empty' }
  | { kind: 'error'; title: string; hint: string }
  | { kind: 'offline' } // backend unreachable: setup screen + 5 s retry

export type SendStartResult = { ok: true; send: SendPublic } | { ok: false; title: string }

export type TakebackResult =
  | { ok: true }
  | { ok: false; reason: string; hint: string }
  | { ok: false; reason: 'telegram_error'; hint: string }

export interface PrivacyInfo {
  lines: string[]
}

export interface TidyResult {
  text: string
  check: boolean
}

export type Gesture = 'up' | 'down' | 'tap' | 'double' | 'hold' | 'release'

export const CANCEL_WINDOW_SEC = 5
export const TAKEBACK_WINDOW_SEC = 60
