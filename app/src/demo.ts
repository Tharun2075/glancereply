// Demo mode: built-in sample chats, no backend, no Telegram, no Claude, no network.
// Turned on by `npm run demo` (VITE_GLR_DEMO=1) or `?demo` in the app URL. Nothing is ever sent.
import type { SttResult } from './stt'
import type { Card, CardResult, PrivacyInfo, SendPublic, SendStartResult, TakebackResult, TidyResult } from './types'
import { CANCEL_WINDOW_SEC, TAKEBACK_WINDOW_SEC } from './types'

/** Pure so tests can check it: build-time flag or a `demo` URL parameter. */
export function isDemo(envFlag: string | undefined, search: string): boolean {
  if (envFlag === '1' || envFlag === 'true') return true
  return new URLSearchParams(search).has('demo')
}

export const DEMO = isDemo(import.meta.env.VITE_GLR_DEMO, typeof location === 'undefined' ? '' : location.search)

export const SAMPLE_CARDS: Card[] = [
  {
    chatId: 'demo-maya',
    msgId: 1,
    sender: 'Maya',
    gist: 'Asks if 4:15 still works for coffee',
    reasons: ['asks question', 'time today'],
    drafts: [
      { text: 'Yes, 4:15 works, see you', check: false, ai: true },
      { text: 'Can we do 4:45 instead?', check: true, ai: true },
      { text: "Sorry, can't make it today", check: false, ai: true },
    ],
  },
  {
    chatId: 'demo-sam',
    msgId: 2,
    sender: 'Sam',
    gist: "Needs the slides before Friday's demo",
    reasons: ['asks question', 'deadline'],
    drafts: [
      { text: 'Sending them tonight', check: false, ai: true },
      { text: 'Done by Thursday noon', check: true, ai: true },
      { text: 'Can you take the first half?', check: false, ai: true },
    ],
  },
  {
    chatId: 'demo-dad',
    msgId: 3,
    sender: 'Dad',
    gist: 'Asks if you landed safely',
    reasons: ['asks question'],
    drafts: [
      { text: 'Landed, all good!', check: false, ai: true },
      { text: 'Landed, will call in 1h', check: true, ai: true },
      { text: 'Still waiting to board', check: false, ai: true },
    ],
  },
]

export const DEMO_TRANSCRIPT = 'running ten minutes late sorry'

type DemoSend = SendPublic & { name: string }
type Json = Record<string, unknown>

/** Same surface as ./api (the parts main.ts uses), backed by memory and timers. */
export function createDemoApi(now: () => number = Date.now) {
  let idx = 0
  let n = 0
  const sends = new Map<string, DemoSend>()
  const listeners: ((e: Json) => void)[] = []
  const pub = (s: DemoSend): SendPublic => ({
    sendId: s.sendId,
    chatId: s.chatId,
    state: s.state,
    msgId: s.msgId,
    sendAt: s.sendAt,
    takebackUntil: s.takebackUntil,
  })
  const emit = (s: DemoSend) => listeners.forEach((f) => f({ type: 'send', ...pub(s) }))
  const next = () => {
    idx++
  }
  /** Move a queued send to "sent" once its cancel window is over (nothing leaves the device). */
  const settle = (s: DemoSend): DemoSend => {
    if (s.state === 'queued' && s.sendAt !== null && now() >= s.sendAt) {
      s.state = 'sent'
      s.msgId = 1000 + n
      s.takebackUntil = s.sendAt + TAKEBACK_WINDOW_SEC * 1000
      next()
      emit(s)
    }
    return s
  }

  return {
    toSend: (o: Json): SendPublic => o as unknown as SendPublic,

    async getCard(): Promise<CardResult> {
      if (idx >= SAMPLE_CARDS.length) {
        idx = 0 // the "refresh" after the last sample starts the loop again
        return { kind: 'empty' }
      }
      return { kind: 'card', card: SAMPLE_CARDS[idx] as Card }
    },

    async sendReply(chatId: string, _text: string): Promise<SendStartResult> {
      const card = SAMPLE_CARDS.find((c) => c.chatId === chatId)
      if (!card) return { ok: false, title: 'Demo: unknown chat' }
      const s: DemoSend = {
        sendId: `demo-${++n}`,
        chatId,
        name: card.sender,
        state: 'queued',
        msgId: null,
        sendAt: now() + CANCEL_WINDOW_SEC * 1000,
        takebackUntil: null,
      }
      sends.set(s.sendId, s)
      setTimeout(() => settle(s), CANCEL_WINDOW_SEC * 1000 + 50)
      return { ok: true, send: pub(s) }
    },

    async cancelSend(sendId: string): Promise<{ ok: boolean; state?: string }> {
      const s = sends.get(sendId)
      if (!s) return { ok: false }
      settle(s)
      if (s.state !== 'queued') return { ok: false, state: s.state }
      s.state = 'cancelled'
      emit(s)
      return { ok: true, state: s.state }
    },

    async takeback(sendId: string): Promise<TakebackResult> {
      const s = sends.get(sendId)
      if (!s) return { ok: false, reason: 'unknown', hint: 'Unknown send' }
      settle(s)
      if (s.state === 'queued') return { ok: false, reason: 'not_sent', hint: 'Not sent yet - cancel instead' }
      if (s.state !== 'sent') return { ok: false, reason: 'gone', hint: 'Already gone' }
      if (s.takebackUntil !== null && now() > s.takebackUntil)
        return { ok: false, reason: 'expired', hint: 'Take-back window passed' }
      s.state = 'taken_back'
      emit(s)
      return { ok: true }
    },

    async getSend(sendId: string): Promise<SendPublic | null> {
      const s = sends.get(sendId)
      return s ? pub(settle(s)) : null
    },

    async mute(_chatId: string, _minutes = 60): Promise<boolean> {
      next()
      return true
    },

    async tidy(_chatId: string, text: string): Promise<TidyResult | null> {
      const t = text.trim()
      if (!t) return null
      const tidied = t.charAt(0).toUpperCase() + t.slice(1).replace(/\s+sorry$/i, ', sorry')
      return { text: /[.!?]$/.test(tidied) ? tidied : tidied + '.', check: false }
    },

    async getPrivacy(): Promise<PrivacyInfo> {
      return {
        lines: [
          'Demo mode: sample chats only',
          'No backend, Telegram or Claude',
          'Nothing is sent anywhere',
          `Undo ${CANCEL_WINDOW_SEC}s · take back ${TAKEBACK_WINDOW_SEC}s`,
          'Real app: drafts by Claude',
          'Real app: runs on your own Mac',
        ],
      }
    },

    connectPush(onEvent: (e: Json) => void): () => void {
      listeners.push(onEvent)
      return () => {
        const i = listeners.indexOf(onEvent)
        if (i >= 0) listeners.splice(i, 1)
      }
    },
  }
}

export type DemoApi = ReturnType<typeof createDemoApi>

/** Stand-in for SttSession: no microphone, no socket; "hears" one fixed sentence. */
export class DemoStt {
  push(_frame: Uint8Array): void {}
  abort(): void {}
  finish(): Promise<SttResult> {
    return Promise.resolve({ ok: true, text: DEMO_TRANSCRIPT, bytes: 0 })
  }
}
