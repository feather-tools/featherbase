// #1894: Cmd+Enter in a text box presses the button that finishes what is written (packages/ui-kit/src/finish-key.ts).
// Which button is a question about the page alone, so each case is a small page. That a real record saves this way, and
// that an app sets nothing up, are the scenarios' (scenarios/keyboard-shortcuts.test.tsx).
import { fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { buttonClasses } from '@featherbase/ui-kit'

let pressed: string[] = []
afterEach(() => { document.body.replaceChildren(); pressed = [] })

/** Draws the page; every press on a button and every form sent is written down. */
function page(html: string) {
  const root = document.body.appendChild(document.createElement('div'))
  root.innerHTML = html
  root.addEventListener('click', (e) => { const b = (e.target as Element).closest('button'); if (b) pressed.push(b.textContent!) })
  root.addEventListener('submit', (e) => { e.preventDefault(); pressed.push('(sent)') })
  return root.querySelector('[data-here]')!
}
const keys = (box: Element, more: KeyboardEventInit = {}) => fireEvent.keyDown(box, { key: 'Enter', metaKey: true, composed: true, ...more })
const primary = (words: string, more = '') => `<button type="button" class="${buttonClasses({ variant: 'primary' })}" ${more}>${words}</button>`
const danger = (words: string) => `<button type="button" class="${buttonClasses({ variant: 'danger' })}">${words}</button>`

describe('the button that is pressed', () => {
  test.each([
    ['the primary button beside the box, not Cancel', `<div><textarea data-here></textarea><button>Cancel</button>${primary('Post')}</div>`, ['Post']],
    ['the nearest one, not one further out', `<section><div><input data-here>${primary('Rename')}</div>${primary('Save')}</section>`, ['Rename']],
    ['a danger button where it is what the box is for', `<div><textarea data-here></textarea>${danger('Decline')}<button>Cancel</button></div>`, ['Decline']],
    ["an app's own button, named primary", '<div><textarea data-here></textarea><button class="primary">Send</button></div>', ['Send']],
    ['the submit button of a form, however it looks', '<form><textarea data-here></textarea><button type="button">Close</button><button>Add note</button></form>', ['Add note', '(sent)']],
    ['a form with no button is sent', '<form><input data-here></form>', ['(sent)']],
    ['a box with its own button inside a bigger form', `<form><div><textarea data-here></textarea>${primary('Post')}</div><button>Save all</button></form>`, ['Post']],
    ['several in a form: its submit button', `<form><input data-here>${primary('One')}${primary('Two')}<button>Save all</button></form>`, ['Save all', '(sent)']],
    ['the one a screen names, wherever it is', `${primary('Save', 'id="save"')}<div data-finish-button="save"><textarea data-here></textarea>${primary('Other')}</div>`, ['Save']],
    ['several boxes that share it', `<div><label><input data-here></label><label><input></label><p>${primary('Save')}</p></div>`, ['Save']],
    ['editable text', `<div><p contenteditable="true" data-here></p>${primary('Post')}</div>`, ['Post']],
  ])('%s', (_, html, expected) => {
    expect(keys(page(html))).toBe(false)
    expect(pressed).toEqual(expected)
  })

  test('from inside a shadow root, one outside it', () => {
    const host = page(`<div><span data-here></span>${primary('Post')}</div>`)
    const box = document.createElement('textarea')
    host.attachShadow({ mode: 'open' }).append(box)
    keys(box)
    expect(pressed).toEqual(['Post'])
  })
})

describe('nothing is pressed', () => {
  test.each([
    ['where two could be meant', `<div><input data-here>${primary('Confirm')}${primary('Import')}</div>`],
    ['by a button above the box, such as New', `<main>${primary('New')}<input data-here></main>`],
    ['past the edge of the window the box is in', `<div><div role="dialog"><input data-here></div>${primary('Save')}</div>`],
    ['by a button nobody can see', `<div><input data-here><div hidden>${primary('Save')}</div></div>`],
    ['by the button of another box further down', `<main><div><input data-here></div><section><textarea></textarea>${primary('Post Comment')}</section></main>`],
    ['from a search box', `<div><input type="search" data-here>${primary('Apply')}</div>`],
    ['where a screen says there is none', `<form data-finish-button=""><input data-here><button>Save</button></form>`],
    ['from a tick box', `<form><input type="checkbox" data-here><button>Save</button></form>`],
  ])('%s', (_, html) => {
    expect(keys(page(html))).toBe(true)
    expect(pressed).toEqual([])
  })

  test('by a button that is busy', () => {
    keys(page(`<div><input data-here>${primary('Save', 'disabled')}</div>`))
    expect(pressed).toEqual([])
  })

  test('twice, when the key is held', () => {
    const box = page(`<div><textarea data-here></textarea>${primary('Post')}</div>`)
    keys(box)
    keys(box, { repeat: true })
    expect(pressed).toEqual(['Post'])
  })

  test.each<[string, KeyboardEventInit]>([['Enter alone', { metaKey: false }], ['with Shift', { shiftKey: true }], ['with Alt', { altKey: true }], ['while a word is being finished', { isComposing: true }]])('%s', (_, more) => {
    expect(keys(page(`<div><textarea data-here></textarea>${primary('Post')}</div>`), more)).toBe(true)
    expect(pressed).toEqual([])
  })

  test('when the box has used the key itself', () => {
    const box = page(`<div><input data-here>${primary('Mark Done')}</div>`)
    box.addEventListener('keydown', (e) => e.preventDefault())
    keys(box)
    expect(pressed).toEqual([])
  })
})

test('a long text with no button of its own is left, which saves one that saves when left', () => {
  const box = page(`<main><div><textarea data-here></textarea></div><section><textarea></textarea>${primary('Post Comment')}</section></main>`) as HTMLTextAreaElement
  box.focus()
  expect(keys(box)).toBe(false)
  expect(box).not.toHaveFocus()
  expect(pressed).toEqual([])
})
