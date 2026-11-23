// Pure gesture helpers (no SDK imports) so they can be unit tested.
import type { Gesture } from './types'

/** Console name per input; matches spike/run-spike.sh EVENT_RE ("[event] <name>"). */
export const EVENT_NAMES: Record<Gesture, string> = {
  tap: 'click',
  double: 'double_click',
  up: 'up',
  down: 'down',
  hold: 'long_press',
  release: 'long_press_release',
}

export function eventLine(g: Gesture): string {
  return `[event] ${EVENT_NAMES[g]}`
}

export type RootAction = 'exit' | 'refresh' | 'none'

/**
 * Root pages (card, empty): double-tap leaves the app (Even Hub rule).
 * Refresh: tap on the empty screen, ring scroll down past the last row on the card.
 */
export function rootAction(kind: 'card' | 'empty', g: Gesture, sel = 0): RootAction {
  if (g === 'double') return 'exit'
  if (kind === 'empty') return g === 'tap' ? 'refresh' : 'none'
  return g === 'down' && sel >= 3 ? 'refresh' : 'none'
}
