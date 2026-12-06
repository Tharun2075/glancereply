// Pure state -> text. Glasses screen: monochrome, <= 4 lines, <= 40 chars each, word-safe.
import { offlineLines } from './setup'
import type { Card, Draft } from './types'

export const MAX_LINES = 4
export const MAX_COLS = 40

export type Screen =
  | { kind: 'loading' }
  | { kind: 'empty' }
  | { kind: 'offline'; setupDone: boolean } // backend unreachable, retrying
  | { kind: 'card'; card: Card; sel: number } // sel 0..2 = draft, 3 = mute
  | { kind: 'voice' }
  | { kind: 'transcript'; raw: string; tidy: string | null; showTidy: boolean }
  | { kind: 'sending'; name: string; text: string; secs: number }
  | { kind: 'sent'; name: string; secs: number }
  | { kind: 'message'; text: string } // refused / error / muted: tap goes back
  | { kind: 'privacy'; lines: string[]; scroll: number }

const ELLIPSIS = '…'

/** Collapse whitespace and split into words. */
function words(s: string): string[] {
  return s.split(/\s+/).filter(Boolean)
}

/** Clip one line to `cols` at a word boundary, adding … when text was dropped. */
export function clip(s: string, cols = MAX_COLS): string {
  const ws = words(s)
  const full = ws.join(' ')
  if (full.length <= cols) return full
  let out = ''
  for (const w of ws) {
    const next = out ? `${out} ${w}` : w
    if (next.length + 1 > cols) break
    out = next
  }
  // A single word longer than the line is the only case that cuts inside a word.
  if (!out) out = (ws[0] ?? '').slice(0, cols - 1)
  return out + ELLIPSIS
}

/** Wrap to at most `maxLines` lines of `cols` chars, breaking only between words. */
export function wrap(s: string, maxLines: number, cols = MAX_COLS): string[] {
  const lines: string[] = []
  let cur = ''
  const ws = words(s)
  let i = 0
  for (; i < ws.length; i++) {
    const w = ws[i] as string
    const next = cur ? `${cur} ${w}` : w
    if (next.length <= cols) {
      cur = next
      continue
    }
    if (cur) {
      if (lines.length + 1 >= maxLines) break
      lines.push(cur)
      cur = ''
    }
    if (w.length > cols) {
      // unbreakable token: hard cut, the only mid-word case
      if (lines.length + 1 >= maxLines) {
        cur = w
        i++
        break
      }
      lines.push(w.slice(0, cols))
      continue
    }
    cur = w
  }
  const rest = ws.slice(i).join(' ')
  if (cur) lines.push(rest ? clip(`${cur} ${rest}`, cols) : clip(cur, cols))
  else if (rest) lines.push(clip(rest, cols))
  return lines.slice(0, maxLines)
}

/** Drop anything past MAX_LINES; clip only an over-long line (keeps indents and double spaces). */
function fit(lines: string[]): string[] {
  return lines.slice(0, MAX_LINES).map((l) => (l.length <= MAX_COLS ? l : clip(l)))
}

/** Lines of the text being sent: never ellipsized, so the user reads every word before it goes. */
export const SEND_LINES = 3
const INDENT = '  '

/** Wrap `s` into at most `maxLines` lines, or null when it would need an ellipsis. */
export function wrapWhole(s: string, maxLines: number, cols = MAX_COLS): string[] | null {
  const full = words(s).join(' ')
  if (!full) return null
  const lines = wrap(full, maxLines, cols)
  return lines.join(' ') === full ? lines : null
}

/** True when `s` can be shown in full on the send/confirm screens. */
export function showable(s: string): boolean {
  return wrapWhole(s, SEND_LINES) !== null
}

/**
 * Card: line 1 sender + gist; then the SELECTED draft in full (word-wrapped, never ellipsized);
 * last line position + hints. A draft too long to show cannot be sent from the card.
 */
export function cardLines(card: Card, sel: number): string[] {
  const n = card.drafts.length
  const head = clip(`${card.sender} · ${card.gist}`)
  if (sel >= n) {
    return [head, ...wrap(`> Mute ${card.sender} for 1h`, 2), 'M  ring: refresh  tap: mute']
  }
  const dr = card.drafts[sel] as Draft
  const pos = `${sel + 1}/${n}`
  const foot = `${pos}${dr.check ? ' check facts' : ''}  ring: next  tap: send`
  const body = wrapWhole(dr.text, 2, MAX_COLS - INDENT.length)
  if (body) {
    const shown = body.map((l, i) => (i === 0 ? '> ' : INDENT) + l)
    const label = INDENT + (dr.ai ? 'AI draft · hold: speak' : 'Quick reply · hold: speak')
    return [head, ...shown, ...(shown.length < 2 ? [label] : []), foot]
  }
  // Rare (backend clips drafts to 30 chars): give the header line to the draft too.
  const tall = wrapWhole(dr.text, SEND_LINES)
  if (tall) return [...tall, foot]
  return [head, 'Draft too long to show in full', 'Hold: speak your own reply', `${pos}  ring: next`]
}

/** Demo mode marks every send screen so nobody thinks a sample reply really went out. */
export const DEMO_NOTE = 'demo: not sent'

export function render(s: Screen, demo = false): string[] {
  const lines = renderScreen(s)
  if (!demo) return lines
  if (s.kind === 'sending') return [...lines.slice(0, 3), `Double-tap cancel · ${DEMO_NOTE}`]
  if (s.kind === 'sent') return [clip(`Demo: not sent to ${s.name}`), ...lines.slice(1)]
  return lines
}

function renderScreen(s: Screen): string[] {
  switch (s.kind) {
    case 'loading':
      return ['GlanceReply', 'Loading…']
    case 'empty':
      return ['All clear', 'No opted-in chat needs you', 'Tap: refresh · double-tap: exit']
    case 'offline':
      return offlineLines(s.setupDone)
    case 'card':
      return fit(cardLines(s.card, s.sel))
    case 'voice':
      return ['Listening… release to stop', '(hold the touchpad)', 'Double-tap: cancel']
    case 'transcript': {
      const shown = s.showTidy && s.tidy ? s.tidy : s.raw
      if (!shown.trim()) return ["Didn't catch that - hold to retry", 'Double-tap: back']
      const label = s.tidy ? (s.showTidy ? 'Tidied (ring: raw):' : 'You said (ring: tidy):') : 'You said:'
      const two = wrapWhole(shown, 2)
      if (two) return [label, ...two, 'Tap send · double-tap discard']
      const tall = wrapWhole(shown, SEND_LINES)
      if (tall) return [...tall, 'Tap send · double-tap discard']
      return ['Too long to show in full', 'Hold: say it shorter', 'Double-tap: discard']
    }
    case 'sending': {
      const two = wrapWhole(s.text, 2)
      if (two) return [clip(`Sending to ${s.name} in ${s.secs}s`), ...two, 'Double-tap to cancel']
      // not reached from the app: main.ts only sends showable() text
      const tall = wrapWhole(s.text, SEND_LINES) ?? wrap(s.text, SEND_LINES)
      return [clip(`${s.secs}s · double-tap cancel · to ${s.name}`), ...tall]
    }
    case 'sent':
      return [
        clip(`Sent to ${s.name}`),
        `Take back: double-tap (${s.secs}s)`,
        'Tap: next card',
      ]
    case 'message':
      return [...wrap(s.text, 3), 'Tap: back']
    case 'privacy': {
      const start = Math.max(0, Math.min(s.scroll, Math.max(0, s.lines.length - MAX_LINES)))
      return s.lines.slice(start, start + MAX_LINES).map((l) => clip(l))
    }
  }
}

export function renderText(s: Screen): string {
  return render(s).join('\n')
}
