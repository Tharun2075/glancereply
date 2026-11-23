import { describe, expect, it } from 'vitest'
import { EVENT_NAMES, eventLine, rootAction } from '../src/gestures'
import type { Gesture } from '../src/types'

// Mirrors spike/run-spike.sh: EVENT_RE='\[event\] %s', long_press must not match long_press_release.
const SPIKE_ACTIONS = ['click', 'double_click', 'up', 'down', 'long_press', 'long_press_release']

describe('F4 event log lines', () => {
  it('every gesture logs one spike action name', () => {
    expect(Object.values(EVENT_NAMES).sort()).toEqual([...SPIKE_ACTIONS].sort())
  })
  it('lines match the spike EVENT_RE', () => {
    for (const [g, name] of Object.entries(EVENT_NAMES)) {
      let re = `\\[event\\] ${name}`
      if (name === 'long_press') re += '([^_]|$)'
      expect(eventLine(g as Gesture)).toMatch(new RegExp(re))
    }
    expect(eventLine('release')).not.toMatch(/\[event\] long_press([^_]|$)/)
  })
})

describe('F2 root-page gestures', () => {
  it('double-tap exits on card and empty', () => {
    expect(rootAction('card', 'double', 0)).toBe('exit')
    expect(rootAction('card', 'double', 2)).toBe('exit')
    expect(rootAction('empty', 'double')).toBe('exit')
  })
  it('refresh: tap on empty, ring down past the last row on card', () => {
    expect(rootAction('empty', 'tap')).toBe('refresh')
    expect(rootAction('card', 'down', 3)).toBe('refresh')
    expect(rootAction('card', 'down', 1)).toBe('none')
    expect(rootAction('card', 'tap', 0)).toBe('none') // tap still sends
  })
})
