import type { Card, CardResult, PrivacyInfo, SendPublic, SendStartResult, TakebackResult, TidyResult } from './types'
import { CANCEL_WINDOW_SEC, TAKEBACK_WINDOW_SEC } from './types'

// Must equal the app.json network whitelist (127.0.0.1 reaches only the simulator, not real glasses).
// ./setup.sh puts your Mac's LAN address in app/.env.local (VITE_GLR_HOST, never committed) for real glasses.
// Dev builds may point at another local port (?backend=PORT) when 18787 is held by another job.
const devPort = import.meta.env.DEV ? new URLSearchParams(location.search).get('backend') : null
const PORT = devPort && /^\d{2,5}$/.test(devPort) ? devPort : '18787'
const envHost = import.meta.env.VITE_GLR_HOST ?? ''
const HOST = /^[0-9.]{7,15}$|^[a-z0-9.-]+\.local$/i.test(envHost) ? envHost : '127.0.0.1'
export const BACKEND = `http://${HOST}:${PORT}`
export const BACKEND_WS = `ws://${HOST}:${PORT}`
// Per-install token from backend/scripts/setup-token.sh, baked in at build time (app/.env.local).
export const TOKEN: string = import.meta.env.VITE_GLR_TOKEN ?? ''
/** WebSocket URL with the token (browsers cannot set headers on a WS upgrade). */
export const wsUrl = (path: string): string => `${BACKEND_WS}${path}?token=${encodeURIComponent(TOKEN)}`

export const REFUSAL_HINTS: Record<string, string> = {
  edited: 'Edited on phone - open on phone',
  replied: 'They already replied - open on phone',
  reacted: 'They reacted - open on phone',
  gone: 'Already gone',
  expired: 'Take-back window passed',
  not_sent: 'Not sent yet - cancel instead',
  unknown: 'Unknown send',
}

type Json = Record<string, unknown>

async function call(path: string, init?: RequestInit): Promise<{ status: number; body: Json }> {
  const res = await fetch(BACKEND + path, {
    ...init,
    headers: init?.body ? { 'content-type': 'application/json', 'x-glr-token': TOKEN } : { 'x-glr-token': TOKEN },
  })
  let body: Json = {}
  try {
    body = (await res.json()) as Json
  } catch {
    /* non-JSON body: keep {} */
  }
  return { status: res.status, body }
}

const post = (path: string, data: unknown) => call(path, { method: 'POST', body: JSON.stringify(data) })
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d)
const numOrNull = (v: unknown): number | null => (typeof v === 'number' ? v : null)

export function toSend(o: Json, fallbackChat = ''): SendPublic {
  return {
    sendId: str(o.sendId),
    chatId: str(o.chatId, fallbackChat),
    state: str(o.state, 'queued') as SendPublic['state'],
    msgId: numOrNull(o.msgId),
    sendAt: numOrNull(o.sendAt),
    takebackUntil: numOrNull(o.takebackUntil),
  }
}

/** The backend sends the card flat ({chatId, msgId, ...}); {card: {...}} is also accepted. */
export function cardOf(body: Json): Card | null {
  if (body.empty === true) return null
  const c = (body.card && typeof body.card === 'object' ? body.card : body) as Json
  return typeof c.chatId === 'string' && Array.isArray(c.drafts) ? (c as unknown as Card) : null
}

export async function getCard(): Promise<CardResult> {
  try {
    const { status, body } = await call('/card')
    if (status === 401) return { kind: 'error', title: 'Token mismatch', hint: 'Rebuild the app after scripts/setup-token.sh' }
    if (status === 503) return { kind: 'error', title: 'Drafts unavailable', hint: str(body.hint, 'Backend has no LLM key') }
    if (status !== 200) return { kind: 'error', title: `Backend error ${status}`, hint: '' }
    const card = cardOf(body)
    return card ? { kind: 'card', card } : { kind: 'empty' }
  } catch {
    return { kind: 'offline' }
  }
}

export async function sendReply(chatId: string, text: string): Promise<SendStartResult> {
  try {
    const { status, body } = await post('/send', { chatId, text })
    if (status === 403) return { ok: false, title: 'Chat not opted in - open on phone' }
    if (status !== 200 && status !== 201) return { ok: false, title: `Send failed (${status})` }
    return { ok: true, send: toSend((body.send as Json | undefined) ?? body, chatId) }
  } catch {
    return { ok: false, title: 'Backend offline' }
  }
}

export async function cancelSend(sendId: string): Promise<{ ok: boolean; state?: string }> {
  try {
    const { body } = await post('/cancel', { sendId })
    return { ok: body.ok === true, state: typeof body.state === 'string' ? body.state : undefined }
  } catch {
    return { ok: false }
  }
}

export async function takeback(sendId: string): Promise<TakebackResult> {
  try {
    const { status, body } = await post('/takeback', { sendId })
    if (body.ok === true) return { ok: true }
    if (status === 502) return { ok: false, reason: 'telegram_error', hint: 'Telegram error - tap again to retry' }
    const reason = str(body.reason, 'unknown')
    const base = str(body.hint) || REFUSAL_HINTS[reason] || REFUSAL_HINTS.unknown!
    return { ok: false, reason, hint: base }
  } catch {
    return { ok: false, reason: 'offline', hint: 'Backend offline' }
  }
}

export async function getSend(sendId: string): Promise<SendPublic | null> {
  try {
    const { status, body } = await call(`/send/${encodeURIComponent(sendId)}`)
    return status === 200 ? toSend(body) : null
  } catch {
    return null
  }
}

export async function mute(chatId: string, minutes = 60): Promise<boolean> {
  try {
    const { body } = await post('/mute', { chatId, minutes })
    return body.ok === true
  } catch {
    return false
  }
}

/** null = tidy unavailable (503 or offline): caller shows the raw transcript. */
export async function tidy(chatId: string, text: string): Promise<TidyResult | null> {
  try {
    const { status, body } = await post('/tidy', { chatId, text })
    if (status !== 200 || typeof body.text !== 'string') return null
    return { text: body.text, check: body.check === true }
  } catch {
    return null
  }
}

export async function getPrivacy(): Promise<PrivacyInfo> {
  try {
    const { status, body } = await call('/privacy')
    if (status !== 200) throw new Error(String(status))
    const opt = Array.isArray(body.optInChats) ? body.optInChats.length : 0
    const models = Array.isArray(body.models) ? body.models.join(', ') : str(body.models)
    return {
      lines: [
        `Only ${opt} opted-in chats read`,
        body.storesMessageBodies === false ? 'Nothing stored · keys on server' : 'Message bodies are stored',
        `${str(body.draftsLabel, 'AI draft')}: drafts by Claude`,
        `Undo ${numOr(body.cancelWindowSec, CANCEL_WINDOW_SEC)}s · take back ${numOr(body.takebackWindowSec, TAKEBACK_WINDOW_SEC)}s`,
        ...(models ? [`Models: ${models}`] : []),
        ...(body.onlyOptInTextLeavesDevice === true ? ['Only opted-in text leaves device'] : []),
      ],
    }
  } catch {
    return { lines: ['Privacy info unavailable', 'Backend offline'] }
  }
}

const numOr = (v: unknown, d: number): number => (typeof v === 'number' ? v : d)

/** Push channel: `send` state changes and `inbox` pings. Reconnects with a fixed 3 s back-off. */
export function connectPush(onEvent: (e: Json) => void): () => void {
  let ws: WebSocket | null = null
  let stopped = false
  const open = () => {
    if (stopped) return
    try {
      ws = new WebSocket(wsUrl('/ws'))
    } catch {
      setTimeout(open, 3000)
      return
    }
    ws.onmessage = (m) => {
      try {
        onEvent(JSON.parse(String(m.data)) as Json)
      } catch {
        /* ignore malformed push */
      }
    }
    ws.onclose = () => {
      if (!stopped) setTimeout(open, 3000)
    }
    ws.onerror = () => ws?.close()
  }
  open()
  return () => {
    stopped = true
    ws?.close()
  }
}
