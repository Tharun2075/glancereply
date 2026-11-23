import { describe, expect, it } from 'vitest'
import { SETUP_KEY, RETRY_MS, isSetupDone, markSetupDone, offlineLines, type KV } from '../src/setup'
import { render } from '../src/screens'

const mem = (): KV & { m: Map<string, string> } => {
  const m = new Map<string, string>()
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }
}

describe('F3 backend offline', () => {
  it('retries every 5 s', () => expect(RETRY_MS).toBe(5000))
  it('remembers setup in storage', () => {
    const kv = mem()
    expect(isSetupDone(kv)).toBe(false)
    markSetupDone(kv)
    expect(kv.m.get(SETUP_KEY)).toBe('1')
    expect(isSetupDone(kv)).toBe(true)
  })
  it('survives blocked storage', () => {
    const bad: KV = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') } }
    expect(isSetupDone(bad)).toBe(false)
    expect(() => markSetupDone(bad)).not.toThrow()
  })
  it('screen says what to start on the Mac and fits 40 cols', () => {
    for (const done of [false, true]) {
      const lines = render({ kind: 'offline', setupDone: done })
      expect(lines.join(' ')).toMatch(/npm start/)
      expect(lines.join(' ')).toMatch(/Mac/)
      for (const l of lines) expect(l.length).toBeLessThanOrEqual(40)
    }
    expect(offlineLines(false)[0]).toMatch(/^Setup/)
  })
})

describe('F6 check flag', () => {
  it('names the check on the hint line, not a bare "!"', () => {
    const card = {
      chatId: 'c', sender: 'Ana', gist: 'dinner?', reasons: [],
      drafts: [{ text: 'Yes 7pm', check: true, ai: true }, { text: 'No', check: false, ai: true }],
    }
    const lines = render({ kind: 'card', card: card as never, sel: 0 })
    expect(lines[1]).toBe('> Yes 7pm')
    expect(lines[3]).toMatch(/^1\/2 check facts/)
    expect(render({ kind: 'card', card: card as never, sel: 1 })[3]).not.toMatch(/check/)
    expect(lines.join(' ')).not.toMatch(/!/)
  })
  it('empty hint names the new gestures', () => {
    expect(render({ kind: 'empty' }).join(' ')).toMatch(/Tap: refresh · double-tap: exit/)
  })
})
