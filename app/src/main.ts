import {
  AudioInputSource,
  CreateStartUpPageContainer,
  OsEventTypeList,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import * as live from './api'
import { DEMO, DemoStt, createDemoApi } from './demo'
import { eventLine, rootAction } from './gestures'
import { RETRY_MS, isSetupDone, markSetupDone } from './setup'
import { render, showable, type Screen } from './screens'
import { SttSession, toBytes } from './stt'
import { CANCEL_WINDOW_SEC, TAKEBACK_WINDOW_SEC, type Card, type Gesture, type SendPublic } from './types'

const api = DEMO ? createDemoApi() : live

const CONTAINER_ID = 1
const CONTAINER_NAME = 'card'

let bridge: EvenAppBridge
let screen: Screen = { kind: 'loading' }
/** Bumped on every screen change; async continuations bail when it moved on. */
let gen = 0
let card: Card | null = null
let cur: { send: SendPublic; name: string } | null = null
let stt: SttSession | DemoStt | null = null
let chatForTidy = ''
let tick: ReturnType<typeof setInterval> | null = null
let uiQueue: Promise<unknown> = Promise.resolve()
let retry: ReturnType<typeof setTimeout> | null = null

// ---- drawing -------------------------------------------------------------

function draw(): void {
  const text = render(screen, DEMO).join('\n')
  // Message text only reaches the console in dev builds (simulator proof); never in production.
  console.log(`[glancereply] screen ${screen.kind}${import.meta.env.DEV ? ': ' + text.replace(/\n/g, ' | ') : ''}`)
  uiQueue = uiQueue.then(() =>
    bridge
      .textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: CONTAINER_ID,
          containerName: CONTAINER_NAME,
          contentOffset: 0,
          contentLength: 1000,
          content: text,
        }),
      )
      .catch((e) => console.log('[glancereply] draw failed', String(e))),
  )
}

function go(s: Screen): void {
  gen++
  stopTick()
  screen = s
  draw()
}

function stopTick(): void {
  if (tick) clearInterval(tick)
  tick = null
}

// ---- flows ---------------------------------------------------------------

async function loadCard(): Promise<void> {
  const g = ++gen
  stopTick()
  screen = { kind: 'loading' }
  draw()
  const r = await api.getCard()
  if (g !== gen) return
  if (r.kind === 'offline') {
    go({ kind: 'offline', setupDone: isSetupDone() })
    if (retry) clearTimeout(retry)
    retry = setTimeout(() => {
      retry = null
      if (screen.kind === 'offline') void loadCard()
    }, RETRY_MS)
    return
  }
  markSetupDone()
  if (r.kind === 'card') {
    card = r.card
    go({ kind: 'card', card: r.card, sel: 0 })
  } else if (r.kind === 'empty') {
    card = null
    go({ kind: 'empty' })
  } else {
    go({ kind: 'message', text: [r.title, r.hint].filter(Boolean).join(' - ') })
  }
}

function secsLeft(until: number | null, fallback: number): number {
  if (until === null) return fallback
  return Math.max(0, Math.ceil((until - Date.now()) / 1000))
}

async function startSend(chatId: string, name: string, text: string): Promise<void> {
  const g = ++gen
  const r = await api.sendReply(chatId, text)
  if (g !== gen) return
  if (!r.ok) return go({ kind: 'message', text: r.title })
  cur = { send: r.send, name }
  showSendState(r.send)
}

/** Map a public send state onto a screen (also used for WS pushes). */
function showSendState(s: SendPublic): void {
  if (!cur || cur.send.sendId !== s.sendId) return
  cur.send = s
  const name = cur.name
  if (s.state === 'queued' || s.state === 'sending') {
    if (screen.kind === 'sending' && s.state === 'sending' && tick) return
    const until = s.sendAt
    const text = screen.kind === 'sending' ? screen.text : ''
    gen++
    stopTick()
    screen = { kind: 'sending', name, text, secs: secsLeft(until, CANCEL_WINDOW_SEC) }
    draw()
    tick = setInterval(() => {
      if (screen.kind !== 'sending' || !cur) return stopTick()
      screen = { ...screen, secs: secsLeft(cur.send.sendAt, 0) }
      draw()
      void api.getSend(cur.send.sendId).then((p) => p && p.state !== 'queued' && showSendState(p))
    }, 1000)
  } else if (s.state === 'sent') {
    if (screen.kind === 'sent') return
    go({ kind: 'sent', name, secs: secsLeft(s.takebackUntil, TAKEBACK_WINDOW_SEC) })
    tick = setInterval(() => {
      if (screen.kind !== 'sent' || !cur) return stopTick()
      screen = { ...screen, secs: secsLeft(cur.send.takebackUntil, 0) }
      draw()
    }, 1000)
  } else if (s.state === 'cancelled') go({ kind: 'message', text: 'Cancelled - not sent' })
  else if (s.state === 'taken_back') go({ kind: 'message', text: 'Taken back' })
  else go({ kind: 'message', text: 'Send failed - open on phone' })
}

async function openPrivacy(): Promise<void> {
  const g = ++gen
  const p = await api.getPrivacy()
  if (g === gen) go({ kind: 'privacy', lines: p.lines, scroll: 0 })
}

async function startDictation(): Promise<void> {
  if (!card) return
  chatForTidy = card.chatId
  go({ kind: 'voice' })
  stt?.abort()
  if (DEMO) {
    stt = new DemoStt() // demo: no mic, no socket; release "hears" a fixed sentence
    return
  }
  stt = new SttSession()
  const ok = await bridge.audioControl(true, AudioInputSource.Glasses).catch(() => false)
  if (!ok && screen.kind === 'voice') {
    stt.abort()
    stt = null
    go({ kind: 'message', text: "Mic didn't open - hold to retry" })
  }
}

async function stopDictation(): Promise<void> {
  const s = stt
  stt = null
  await bridge.audioControl(false).catch(() => false)
  if (!s) return
  const g = gen
  const r = await s.finish()
  if (g !== gen) return
  const raw = r.ok ? r.text.trim() : ''
  go({ kind: 'transcript', raw, tidy: null, showTidy: false })
  if (!raw) return
  const g2 = gen
  const t = await api.tidy(chatForTidy, raw)
  if (g2 !== gen || !t || screen.kind !== 'transcript') return
  screen = { kind: 'transcript', raw, tidy: t.text, showTidy: true }
  draw()
}

function cancelDictation(): void {
  stt?.abort()
  stt = null
  void bridge.audioControl(false).catch(() => false)
  go(card ? { kind: 'card', card, sel: 0 } : { kind: 'empty' })
}

// ---- gesture map -----------------------------------------

async function onGesture(g: Gesture): Promise<void> {
  const s = screen
  switch (s.kind) {
    case 'loading':
      return
    case 'offline':
      if (g === 'double') await exitApp()
      else if (g === 'tap') await loadCard()
      return
    case 'empty':
    case 'card': {
      const a = rootAction(s.kind, g, s.kind === 'card' ? s.sel : 0)
      if (a === 'exit') return exitApp()
      if (a === 'refresh') return loadCard()
      if (s.kind === 'empty') return
      if (g === 'down') go({ ...s, sel: Math.min(3, s.sel + 1) })
      else if (g === 'up') {
        if (s.sel === 0) await openPrivacy()
        else go({ ...s, sel: s.sel - 1 })
      } else if (g === 'tap') {
        if (s.sel === 3) {
          const ok = await api.mute(s.card.chatId, 60)
          go({ kind: 'message', text: ok ? `Muted ${s.card.sender} for 1h` : 'Mute failed' })
        } else {
          const text = s.card.drafts[s.sel]?.text
          // only send what the card showed in full
          if (text && showable(text)) {
            screen = { kind: 'sending', name: s.card.sender, text, secs: CANCEL_WINDOW_SEC }
            draw()
            await startSend(s.card.chatId, s.card.sender, text)
          }
        }
      } else if (g === 'hold') await startDictation()
      return
    }
    case 'voice':
      if (g === 'release') await stopDictation()
      else if (g === 'double') cancelDictation()
      return
    case 'transcript':
      if (g === 'up' || g === 'down') {
        if (s.tidy) go({ ...s, showTidy: !s.showTidy })
      } else if (g === 'tap') {
        const shown = (s.showTidy && s.tidy ? s.tidy : s.raw).trim()
        if (shown && card && showable(shown)) {
          screen = { kind: 'sending', name: card.sender, text: shown, secs: CANCEL_WINDOW_SEC }
          draw()
          await startSend(card.chatId, card.sender, shown)
        }
      } else if (g === 'double') go(card ? { kind: 'card', card, sel: 0 } : { kind: 'empty' })
      else if (g === 'hold') await startDictation()
      return
    case 'sending':
      if (g === 'double' && cur) {
        const c = cur
        const r = await api.cancelSend(c.send.sendId)
        if (r.ok) go({ kind: 'message', text: 'Cancelled - not sent' })
        else if (r.state === 'sent') showSendState({ ...c.send, state: 'sent' })
        else go({ kind: 'message', text: 'Could not cancel - open on phone' })
      }
      return
    case 'sent':
      if (g === 'tap') await loadCard()
      else if (g === 'double' && cur) {
        const r = await api.takeback(cur.send.sendId)
        go({ kind: 'message', text: r.ok ? 'Taken back' : r.hint })
      }
      return
    case 'message':
      if (g === 'tap') await loadCard()
      return
    case 'privacy':
      if (g === 'up') go({ ...s, scroll: Math.max(0, s.scroll - 1) })
      else if (g === 'down') go({ ...s, scroll: s.scroll + 1 })
      else if (g === 'tap') go(card ? { kind: 'card', card, sel: 0 } : { kind: 'empty' })
      return
  }
}

/** Root-page double-tap leaves the app (Even Hub rule); 1 = exit straight away. */
async function exitApp(): Promise<void> {
  stopTick()
  if (retry) clearTimeout(retry)
  console.log('[glancereply] exit')
  await bridge.shutDownPageContainer(1)
}

// ---- event decoding --------------------------------------------------------

/** CLICK has no eventType on the wire (0 is dropped): undefined in sysEvent means click. */
function decode(e: EvenHubEvent): Gesture | null {
  const t = e.textEvent?.eventType ?? e.listEvent?.eventType
  if (t === OsEventTypeList.SCROLL_TOP_EVENT) return 'up'
  if (t === OsEventTypeList.SCROLL_BOTTOM_EVENT) return 'down'
  if (e.sysEvent) {
    switch (e.sysEvent.eventType ?? OsEventTypeList.CLICK_EVENT) {
      case OsEventTypeList.CLICK_EVENT:
        return 'tap'
      case OsEventTypeList.DOUBLE_CLICK_EVENT:
        return 'double'
      case OsEventTypeList.LONG_PRESS_EVENT:
        return 'hold'
      case OsEventTypeList.LONG_PRESS_RELEASE_EVENT:
        return 'release'
      case OsEventTypeList.SCROLL_TOP_EVENT:
        return 'up'
      case OsEventTypeList.SCROLL_BOTTOM_EVENT:
        return 'down'
    }
  }
  return null
}

function onEvent(e: EvenHubEvent): void {
  const pcm = e.audioEvent?.audioPcm
  if (pcm !== undefined) {
    const b = toBytes(pcm)
    if (b && stt) stt.push(b)
    return
  }
  const g = decode(e)
  if (g) console.log(eventLine(g))
  if (g) void onGesture(g).catch((err) => console.log('[glancereply] gesture error', String(err)))
}

// ---- boot ------------------------------------------------------------------

async function boot(): Promise<void> {
  bridge = await waitForEvenAppBridge()
  const rc = await bridge.createStartUpPageContainer(
    new CreateStartUpPageContainer({
      containerTotalNum: 1,
      textObject: [
        new TextContainerProperty({
          containerID: CONTAINER_ID,
          containerName: CONTAINER_NAME,
          xPosition: 0,
          yPosition: 0,
          width: 576,
          height: 288,
          borderWidth: 0,
          borderColor: 0,
          borderRadius: 0,
          paddingLength: 8,
          isEventCapture: 1,
          content: render(screen, DEMO).join('\n'),
        }),
      ],
    }),
  )
  if (Number(rc) !== 0) {
    console.log(`[glancereply] startup failed rc=${String(rc)}`)
    return
  }
  bridge.onEvenHubEvent(onEvent)
  api.connectPush((m) => {
    if (m.type === 'send' && typeof m.sendId === 'string') showSendState(api.toSend(m))
    else if (m.type === 'inbox' && (screen.kind === 'empty' || screen.kind === 'loading')) void loadCard()
  })
  console.log('[glancereply] ready')
  void loadCard()
}

boot().catch((e) => console.log('[glancereply] boot failed', String(e)))
