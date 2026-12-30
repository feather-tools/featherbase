// #1908: the keys that finish a box, shown beside the button they press (packages/ui-kit/src/finish-hint.ts). jsdom lays
// nothing out, so each case says where things are; that it stands well on a real page is for a real browser.
import { act, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { scenarioFor } from 'server/test/scenario'
import { FINISH_KEYS, buttonClasses, installFinishKeys } from '@featherbase/ui-kit'

const scenario = scenarioFor(test, 'keyboard-shortcuts')
const SAVE = buttonClasses({ variant: 'primary' })
type Rect = [left: number, top: number, width: number, height: number]
let stop: () => void
const rectOf = (element: Element): DOMRect => {
  const [left, top, width, height] = element.getAttribute('popover') ? [0, 0, 60, 16] : (JSON.parse(element.getAttribute('data-at') ?? '[0,0,0,0]') as Rect)
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return rectOf(this) })
  // The innermost, last drawn of what is there; the hint itself takes no pointer.
  document.elementFromPoint = (x, y) => [...document.querySelectorAll('[data-at]')].filter((e) => { const r = rectOf(e); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom }).at(-1) ?? null
  stop = installFinishKeys(document)
})
afterEach(() => { stop(); document.body.replaceChildren(); vi.useRealTimers(); vi.restoreAllMocks(); Reflect.deleteProperty(document, 'elementFromPoint'); Reflect.deleteProperty(Range.prototype, 'getClientRects') })

/** A dialog with a long text and its buttons in a line at the bottom. */
const dialog = (buttons: string, more = '') => `<div role="dialog" data-at="[100,100,600,400]"><textarea data-at="[120,120,560,200]"></textarea>${more}<div data-at="[120,440,560,40]">${buttons}</div></div>`
const button = (words: string, at: Rect, more = '') => `<button type="button" class="${words === 'Cancel' ? '' : SAVE}" data-at="${JSON.stringify(at)}" ${more}>${words}</button>`
function write(html: string, box = 'textarea') {
  document.body.innerHTML = html
  act(() => (document.querySelector(box) as HTMLElement).focus())
}
const writes = () => { act(() => document.querySelector<HTMLElement>('textarea, input')!.focus()) }
const hint = () => document.querySelector<HTMLElement>('[data-testid=finish-hint]')
const spot = () => (hint() ? [parseFloat(hint()!.style.left), parseFloat(hint()!.style.top)] : null)
const save = () => document.querySelector(`.is-primary`)!

describe('where the keys are shown', () => {
  test('before the button, in its own words', () => {
    write(dialog(button('Raise Ticket', [580, 440, 100, 40])))
    expect(hint()).toHaveTextContent(`${FINISH_KEYS} to raise ticket`)
    expect(spot()).toEqual([510, 452])
  })
  test('after the line, where that starts at the edge', () => {
    write(dialog(button('Save', [110, 440, 100, 40]) + button('Cancel', [220, 440, 80, 40])))
    expect(spot()).toEqual([310, 452])
  })
  test('under it, where the line is full', () => {
    write(dialog(button('Save', [101, 440, 598, 30])))
    expect(spot()).toEqual([639, 474])
  })
  test('never over words written there', () => {
    Range.prototype.getClientRects = () => [{ left: 500, right: 575, top: 450, bottom: 470 }] as unknown as DOMRectList
    write(dialog(`Nothing is saved yet ${button('Save', [580, 440, 100, 40])}`))
    expect(spot()).not.toEqual([510, 452])
  })
  test('with a hint of the screen’s own there is no second one', () => {
    write(dialog(`<span data-finish-hint>Ctrl+Enter to send</span>${button('Post', [580, 440, 100, 40])}`))
    expect(hint()).toBeNull()
  })
  test('a button with a long name, or only a drawing: the keys alone', () => {
    write(dialog(button('Replace every one of them with these', [580, 440, 100, 40])))
    expect(hint()!.textContent).toBe(FINISH_KEYS)
  })
})

describe('on the button itself', () => {
  test('a button’s own title stays as it is', () => {
    write(dialog(button('Save', [580, 440, 100, 40], 'title="Keeps your changes"')))
    act(() => (document.activeElement as HTMLElement).blur())
    expect(save()).toHaveAttribute('title', 'Keeps your changes')
  })
  test('gone once the box is left, from the button too', () => {
    write(dialog(button('Save', [580, 440, 100, 40])))
    act(() => (document.activeElement as HTMLElement).blur())
    expect(hint()).toBeNull()
    expect(save()).not.toHaveAttribute('aria-keyshortcuts')
    expect(save()).not.toHaveAttribute('title')
  })
  test('it goes along when the page scrolls', () => {
    write(dialog(button('Save', [580, 440, 100, 40])))
    save().setAttribute('data-at', '[580,430,100,40]')
    fireEvent.scroll(document)
    expect(spot()).toEqual([510, 442])
  })
  test('not in what is no text box', () => {
    write(dialog(button('Save', [580, 440, 100, 40])), 'button')
    expect(hint()).toBeNull()
  })
})

describe('keyboard-shortcuts', () => {
  scenario('The keys stand beside the button they press', async (_, step) => {
    await step(/^a box with "Cancel" and "Raise Ticket"/, () => { document.body.innerHTML = dialog(button('Cancel', [490, 440, 80, 40]) + button('Raise Ticket', [580, 440, 100, 40])) })
    await step('Asha starts to write in the box', writes)
    await step(/stands in that line, before "Cancel"$/, () => { expect(hint()).toHaveTextContent(`${FINISH_KEYS} to raise ticket`); expect(spot()).toEqual([420, 452]) })
    await step('a screen reader hears the keys with "Raise Ticket"', () => expect(save()).toHaveAttribute('aria-keyshortcuts', 'Meta+Enter Control+Enter'))
  })
  scenario('There is no room for them', async (_, step) => {
    await step(/has other things on every side$/, () => { document.body.innerHTML = `<main data-at="[0,0,1000,700]"><textarea data-at="[10,10,500,100]"></textarea><div style="background-color: white" data-at="[400,400,104,44]">${button('Save', [402, 402, 100, 40])}</div></main>` })
    await step('Asha starts to write in the box', writes)
    await step(/^nothing is drawn over them/, () => { expect(hint()).toBeNull(); expect(save()).toHaveAttribute('title', FINISH_KEYS) })
  })
  scenario('They come when the button can be pressed', async (_, step) => {
    await step(/greyed out until something is written$/, () => { document.body.innerHTML = dialog(button('Save', [580, 440, 100, 40], 'disabled')) })
    await step('Asha is in the box and "Save" can be pressed', () => { writes(); expect(hint()).toBeNull(); (save() as HTMLButtonElement).disabled = false })
    await step(/^the keys are shown/, () => { vi.advanceTimersByTime(300); expect(hint()).toHaveTextContent(`${FINISH_KEYS} to save`) })
  })
  scenario('Enter alone does the same', async (_, step) => {
    await step('a form of one line with the button "Find"', () => { document.body.innerHTML = `<form data-at="[0,0,900,600]"><input data-at="[10,10,200,30]">${button('Find', [400, 10, 80, 30])}</form>` })
    await step('Asha is in its box', writes)
    await step('no keys are shown', () => expect(hint()).toBeNull())
  })
  scenario('A touch screen has no such keys', async (_, step) => {
    await step(/^a touch screen, and a box/, () => {
      stop()
      const was = window.matchMedia
      window.matchMedia = ((query: string) => ({ matches: query === '(pointer: coarse)' })) as unknown as typeof window.matchMedia
      stop = installFinishKeys(document)
      window.matchMedia = was
      document.body.innerHTML = dialog(button('Save', [580, 440, 100, 40]))
    })
    await step('Asha starts to write in the box', writes)
    await step('no keys are shown', () => expect(hint()).toBeNull())
  })
})
