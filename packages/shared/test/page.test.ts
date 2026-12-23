import { describe, expect, test } from 'vitest'
import { LIST_PIECES, PAGE_GUIDE, PAGE_STARTER, editPageSource } from '../src'

describe('the guide an agent reads', () => {
  test('holds the page to start from, and names every piece a list can be drawn without', () => {
    expect(PAGE_GUIDE).toContain(PAGE_STARTER)
    for (const piece of LIST_PIECES) expect(PAGE_GUIDE).toContain(piece)
  })
})

describe('editing a page', () => {
  test('each edit is found exactly once, or nothing is changed', () => {
    expect(editPageSource('<p>One</p><p>Two</p>', [{ old_text: 'One', new_text: '1' }, { old_text: '1</p>', new_text: '$&</p>' }])).toBe('<p>$&</p><p>Two</p>')
    expect(() => editPageSource('<p>One</p><p>One</p>', [{ old_text: 'One', new_text: '1' }])).toThrow()
    expect(() => editPageSource('<p>One</p>', [{ old_text: 'Two', new_text: '2' }])).toThrow()
  })
})
