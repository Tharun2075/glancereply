import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { search: '' })
const { cardOf } = await import('../src/api')

const flat = { chatId: '9', msgId: 37, sender: 'Anna', gist: 'g', reasons: [], drafts: [{ text: 'ok', check: true, aiGenerated: true }] }

describe('GET /card reply shape', () => {
  it('reads the flat card the backend sends', () => expect(cardOf(flat)?.chatId).toBe('9'))
  it('also reads a wrapped card', () => expect(cardOf({ card: flat })?.msgId).toBe(37))
  it('empty stays empty', () => {
    expect(cardOf({ empty: true })).toBeNull()
    expect(cardOf({})).toBeNull()
  })
})
