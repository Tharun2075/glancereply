import { describe, expect, it } from 'vitest'
import { MAX_COLS, MAX_LINES, clip, render, showable, wrap, type Screen } from '../src/screens'
import type { Card } from '../src/types'

const LONG =
  'Hey it is me again, could you possibly call me back around four thirty this afternoon about the invoice and the flat viewing tomorrow morning please'
const card = (over: Partial<Card> = {}): Card => ({
  chatId: '1',
  msgId: 1,
  sender: 'Niteesh',
  gist: 'Wants you to call at 4',
  reasons: ['asks question', 'time today'],
  drafts: [
    { text: 'Yes, 4 works', check: true, ai: true },
    { text: 'Make it 5', check: true, ai: true },
    { text: 'Not today', check: false, ai: true },
  ],
  ...over,
})
const longCard = card({
  sender: 'Bartholomew Featherstonehaugh-Smythe',
  gist: LONG,
  reasons: ['asks question', 'time today', 'money', 'deadline', 'long'],
  drafts: [LONG, LONG + ' two', 'Absolutely not today thank you very much'].map((text) => ({ text, check: true, ai: true })),
})

const screens: [string, Screen][] = [
  ['loading', { kind: 'loading' }],
  ['empty', { kind: 'empty' }],
  ...[0, 1, 2, 3].map((i): [string, Screen] => [`card sel ${i}`, { kind: 'card', card: card(), sel: i }]),
  ...[0, 1, 2, 3].map((i): [string, Screen] => [`long card sel ${i}`, { kind: 'card', card: longCard, sel: i }]),
  ['voice', { kind: 'voice' }],
  ['transcript raw', { kind: 'transcript', raw: LONG, tidy: null, showTidy: false }],
  ['transcript tidy', { kind: 'transcript', raw: 'um yes four', tidy: LONG, showTidy: true }],
  ['transcript empty', { kind: 'transcript', raw: '  ', tidy: null, showTidy: false }],
  ['sending', { kind: 'sending', name: 'Anna', text: LONG, secs: 4 }],
  ['sending long name', { kind: 'sending', name: 'Bartholomew Featherstonehaugh-Smythe', text: 'ok', secs: 5 }],
  ['sent', { kind: 'sent', name: 'Anna', secs: 52 }],
  ['sent long name', { kind: 'sent', name: 'Bartholomew Featherstonehaugh-Smythe', secs: 60 }],
  ['message', { kind: 'message', text: 'Edited on phone - open on phone' }],
  ['message long', { kind: 'message', text: LONG + ' ' + LONG }],
  ['privacy', { kind: 'privacy', lines: ['Only 2 opted-in chats read', 'Nothing stored · keys on server', 'Claude drafts, labelled AI draft', 'Undo 5s · take back 60s'], scroll: 0 }],
  ['privacy scrolled', { kind: 'privacy', lines: Array.from({ length: 9 }, (_, i) => `line number ${i} of the privacy text`), scroll: 3 }],
]

/** Every output word must be a whole input word (optionally with a trailing ellipsis). */
function wordSafe(line: string, source: string): boolean {
  const src = new Set(source.split(/[\s]+/))
  return line.split(' ').every((w) => w === '' || src.has(w.replace(/…$/, '')) || src.has(w))
}

describe('T12 screens fit the glasses', () => {
  for (const [name, s] of screens) {
    it(`${name}: <=${MAX_LINES} lines, <=${MAX_COLS} cols`, () => {
      const lines = render(s)
      expect(lines.length).toBeGreaterThan(0)
      expect(lines.length).toBeLessThanOrEqual(MAX_LINES)
      for (const l of lines) expect(l.length).toBeLessThanOrEqual(MAX_COLS)
    })
  }
})

describe('word-safe clipping', () => {
  it('clip never cuts a word', () => {
    const out = clip(LONG)
    expect(out.length).toBeLessThanOrEqual(MAX_COLS)
    expect(out.endsWith('…')).toBe(true)
    expect(wordSafe(out, LONG)).toBe(true)
  })
  it('wrap breaks only between words and ends with … when clipped', () => {
    const out = wrap(LONG + ' ' + LONG, 2)
    expect(out.length).toBe(2)
    for (const l of out) {
      expect(l.length).toBeLessThanOrEqual(MAX_COLS)
      expect(wordSafe(l, LONG)).toBe(true)
    }
    expect(out[1]?.endsWith('…')).toBe(true)
  })
  it('short text is untouched', () => {
    expect(wrap('Yes, 4 works', 2)).toEqual(['Yes, 4 works'])
    expect(clip('Not today')).toBe('Not today')
  })
  it('screens built from long text stay word-safe', () => {
    for (const s of [
      { kind: 'transcript', raw: LONG, tidy: null, showTidy: false } as Screen,
      { kind: 'sending', name: 'Anna', text: LONG, secs: 3 } as Screen,
      { kind: 'message', text: LONG } as Screen,
    ]) {
      for (const l of render(s)) expect(wordSafe(l, LONG + ' You said: Tap send · double-tap discard Sending to Anna in 3s Double-tap to cancel Tap: back Too long to show in full Hold: say it shorter Double-tap: discard 3s · double-tap cancel · to Anna')).toBe(true)
    }
  })
})

// Real drafts are <=30 chars (BUILD-SPEC §8); the v1 demo card cut these to ~3 words.
const DEMO = [
  'Yes, 4:15 works, see you then',
  'Can we do 5 instead?',
  "Sorry, can't make it today",
  'Absolutely, sending it tonight',
  'Ok',
  'Need two more days, is it ok?',
  'Supercalifragilistic works!!!',
]
const norm = (ls: string[]) => ls.map((l) => l.replace(/^[> ] ?/, '').trim()).join(' ')

describe('selected draft is always shown in full (fullreply)', () => {
  for (const text of DEMO) {
    for (const check of [false, true]) {
      it(`"${text}" check=${check}`, () => {
        const c = card({ drafts: [{ text: 'Yes', check: false, ai: true }, { text, check, ai: true }, { text: 'No', check: false, ai: false }] })
        const lines = render({ kind: 'card', card: c, sel: 1 })
        expect(lines.length).toBeLessThanOrEqual(MAX_LINES)
        for (const l of lines) expect(l.length).toBeLessThanOrEqual(MAX_COLS)
        expect(norm(lines.slice(1, 3))).toContain(text)
        expect(lines.join('\n')).not.toContain('…')
        expect(lines[3]).toContain('2/3')
        if (check) expect(lines[3]).toContain('check facts')
        else expect(lines[3]).not.toContain('check')
        const send = render({ kind: 'sending', name: 'Niteesh', text, secs: 5 })
        expect(norm(send.slice(1, -1))).toBe(text)
      })
    }
  }
  it('every screen that may send shows the whole text or refuses', () => {
    for (const text of [LONG, LONG.slice(0, 70), LONG.slice(0, 110)]) {
      const t = render({ kind: 'transcript', raw: text, tidy: null, showTidy: false })
      expect(t.join(' ')).not.toContain('…')
      if (showable(text)) expect(t.join(' ').replace(/\s+/g, ' ')).toContain(text.trim())
      else expect(t[0]).toBe('Too long to show in full')
      const c = render({ kind: 'card', card: card({ drafts: [{ text, check: false, ai: true }] }), sel: 0 })
      for (const l of c) expect(l.length).toBeLessThanOrEqual(MAX_COLS)
      if (showable(text)) expect(c.join(' ').replace(/^> |\s+/g, ' ')).toContain(text.split(' ').slice(-3).join(' '))
    }
  })
  it('long-card draft that cannot fit is refused, not cut', () => {
    expect(showable(longCard.drafts[0]!.text)).toBe(false)
    expect(render({ kind: 'card', card: longCard, sel: 0 })[1]).toBe('Draft too long to show in full')
  })
})

describe('content', () => {
  it('card matches the mock-up', () => {
    const t = render({ kind: 'card', card: card(), sel: 0 })
    expect(t[0]).toBe('Niteesh · Wants you to call at 4')
    expect(t[1]).toBe('> Yes, 4 works')
    expect(t[2]).toBe('  AI draft · hold: speak')
    expect(t[3]).toBe('1/3 check facts  ring: next  tap: send')
    expect(render({ kind: 'card', card: card(), sel: 2 })[3]).toBe('3/3  ring: next  tap: send')
  })
  it('ring past the drafts selects mute', () => {
    const t = render({ kind: 'card', card: card(), sel: 3 })
    expect(t[1]).toBe('> Mute Niteesh for 1h')
    expect(t[2]).toBe('M  ring: refresh  tap: mute')
  })
  it('no glyph the glasses font lacks (U+2713 drew blank in the simulator)', () => {
    for (const [, sc] of screens) for (const l of render(sc)) expect(l).not.toMatch(/\u2713/)
  })
  it('empty transcript says retry', () => {
    expect(render({ kind: 'transcript', raw: '', tidy: null, showTidy: false })[0]).toBe("Didn't catch that - hold to retry")
  })
})
