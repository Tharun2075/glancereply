import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_TRANSCRIPT, DemoStt, SAMPLE_CARDS, createDemoApi, isDemo } from '../src/demo'
import { render } from '../src/screens'
import { CANCEL_WINDOW_SEC, TAKEBACK_WINDOW_SEC } from '../src/types'

const MAX_COLS = 40

describe('demo mode switch', () => {
  it('turns on from the build flag or a demo URL parameter, off otherwise', () => {
    expect(isDemo('1', '')).toBe(true)
    expect(isDemo(undefined, '?demo=1')).toBe(true)
    expect(isDemo(undefined, '?backend=18788')).toBe(false)
    expect(isDemo(undefined, '')).toBe(false)
  })
})

describe('demo api (no network)', () => {
  let t = 1_000_000
  const now = () => t
  const fetchSpy = vi.fn()
  const wsSpy = vi.fn()

  beforeEach(() => {
    t = 1_000_000
    vi.useFakeTimers()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('WebSocket', wsSpy)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(wsSpy).not.toHaveBeenCalled()
  })

  it('serves the sample cards, every one fits the glasses', async () => {
    const api = createDemoApi(now)
    const r = await api.getCard()
    expect(r).toEqual({ kind: 'card', card: SAMPLE_CARDS[0] })
    for (const c of SAMPLE_CARDS) {
      expect(c.drafts.length).toBe(3)
      for (const l of render({ kind: 'card', card: c, sel: 0 }, true)) expect(l.length).toBeLessThanOrEqual(MAX_COLS)
    }
  })

  it('a send waits out the cancel window, then counts as sent without leaving the device', async () => {
    const api = createDemoApi(now)
    const events: unknown[] = []
    api.connectPush((e) => events.push(e))
    const s = await api.sendReply('demo-maya', 'Yes, 4:15 works, see you')
    expect(s.ok).toBe(true)
    if (!s.ok) return
    expect(s.send.state).toBe('queued')
    t += CANCEL_WINDOW_SEC * 1000
    vi.advanceTimersByTime(CANCEL_WINDOW_SEC * 1000 + 100)
    const after = await api.getSend(s.send.sendId)
    expect(after?.state).toBe('sent')
    expect(after?.takebackUntil).toBe(s.send.sendAt! + TAKEBACK_WINDOW_SEC * 1000)
    expect(events).toContainEqual(expect.objectContaining({ type: 'send', state: 'sent' }))
    const next = await api.getCard()
    expect(next.kind === 'card' && next.card.chatId).toBe('demo-sam')
  })

  it('cancel inside 5 s stops the send', async () => {
    const api = createDemoApi(now)
    const s = await api.sendReply('demo-maya', 'x')
    if (!s.ok) throw new Error('send failed')
    t += 2000
    expect(await api.cancelSend(s.send.sendId)).toEqual({ ok: true, state: 'cancelled' })
    t += 10_000
    vi.advanceTimersByTime(10_000)
    expect((await api.getSend(s.send.sendId))?.state).toBe('cancelled')
  })

  it('take back works inside 60 s and is refused after', async () => {
    const api = createDemoApi(now)
    const a = await api.sendReply('demo-maya', 'x')
    const b = await api.sendReply('demo-sam', 'y')
    if (!a.ok || !b.ok) throw new Error('send failed')
    expect((await api.takeback(a.send.sendId)).ok).toBe(false) // still queued
    t += CANCEL_WINDOW_SEC * 1000 + 30_000
    expect(await api.takeback(a.send.sendId)).toEqual({ ok: true })
    expect((await api.getSend(a.send.sendId))?.state).toBe('taken_back')
    t += TAKEBACK_WINDOW_SEC * 1000
    const late = await api.takeback(b.send.sendId)
    expect(late.ok).toBe(false)
  })

  it('privacy says it is a demo; tidy and dictation work offline', async () => {
    const api = createDemoApi(now)
    expect((await api.getPrivacy()).lines.join(' ')).toMatch(/demo/i)
    const heard = await new DemoStt().finish()
    expect(heard).toEqual({ ok: true, text: DEMO_TRANSCRIPT, bytes: 0 })
    const tidy = await api.tidy('demo-maya', DEMO_TRANSCRIPT)
    expect(tidy?.text).toBe('Running ten minutes late, sorry.')
  })
})

describe('demo note on screen', () => {
  it('sending and sent screens say "demo: not sent" within 40 columns', () => {
    const sending = render({ kind: 'sending', name: 'Maya', text: 'Yes, 4:15 works, see you', secs: 5 }, true)
    const sent = render({ kind: 'sent', name: 'Maya', secs: 60 }, true)
    expect(sending.join(' ')).toMatch(/demo: not sent/i)
    expect(sent.join(' ')).toMatch(/demo: not sent/i)
    for (const l of [...sending, ...sent]) expect(l.length).toBeLessThanOrEqual(MAX_COLS)
    expect(sending.length).toBeLessThanOrEqual(4)
  })

  it('the live app never shows the demo note', () => {
    const sent = render({ kind: 'sent', name: 'Maya', secs: 60 })
    expect(sent.join(' ')).not.toMatch(/demo/i)
  })
})
