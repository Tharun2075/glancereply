// Pure state -> text. Glasses screen: monochrome, <= 4 lines, <= 40 chars each, word-safe.
import { offlineLines } from './setup'
import type { Card } from './types'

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

/** Clip each line, drop anything past MAX_LINES. */
function fit(lines: string[]): string[] {
  return lines.slice(0, MAX_LINES).map((l) => clip(l))
}

function cell(marker: boolean, label: string, text: string, width: number): string {
  const head = `${marker ? '>' : ' '}${label} `
  const body = clip(text, Math.max(3, width - head.length))
  return (head + body).padEnd(width, ' ')
}

export function cardLines(card: Card, sel: number): string[] {
  // "!" marks a draft the backend flagged for a check (names, numbers, promises)
  const d = (i: number) => {
    const dr = card.drafts[i]
    return dr ? (dr.check ? '!' : '') + dr.text : '-'
  }
  const reasons = card.reasons.length ? card.reasons.join(' · ') : 'needs you'
  const w = MAX_COLS / 2
  return [
    clip(`${card.sender} · ${card.gist}`),
    clip(`AI draft · ${reasons}`),
    (cell(sel === 0, '1', d(0), w) + cell(sel === 1, '2', d(1), w)).trimEnd(),
    (cell(sel === 2, '3', d(2), w) + cell(sel === 3, 'M', 'Mute 1h', w)).trimEnd(),
  ]
}

export function render(s: Screen): string[] {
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
      return [label, ...wrap(shown, 2), 'Tap send · double-tap discard']
    }
    case 'sending':
      return [
        clip(`Sending to ${s.name} in ${s.secs}s`),
        ...wrap(s.text, 2),
        'Double-tap to cancel',
      ]
    case 'sent':
      return [
        clip(`Sent ✓ to ${s.name}`),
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
