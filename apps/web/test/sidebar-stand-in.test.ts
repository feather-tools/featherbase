// #1768: the sidebar the platform draws before an app has drawn its page (src/bar/stand-in.ts), and the app's element
// taking it over. The first painted frame itself is checked in a browser: e2e-served/sidebar-drawn-once.spec.ts.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { clearSession, setSession } from '../src/lib/api'
import { FeatherbaseSidebar } from '../src/bar/sidebar'
import { standIn } from '../src/bar/stand-in'

if (!customElements.get('featherbase-sidebar')) customElements.define('featherbase-sidebar', FeatherbaseSidebar)
const sidebars = () => [...document.querySelectorAll('featherbase-sidebar')]
const frameOf = (element: Element) => element.shadowRoot!.querySelector('.sidebar-frame')
const settled = () => new Promise((done) => setTimeout(done, 0))
/** The app draws its page, its element in it. */
function appDraws() {
  const page = document.createElement('div')
  page.innerHTML = '<featherbase-sidebar></featherbase-sidebar><main></main>'
  document.body.append(page)
  return page
}
async function nextPage() { document.body.replaceChildren(); await settled() }

beforeEach(() => { setSession('t', { row_id: 'person-a', email: 'a@example.test', full_name: 'A Person' }); window.history.replaceState(null, '', '/planner/') })
afterEach(async () => { vi.useRealTimers(); await nextPage(); clearSession(); window.history.replaceState(null, '', '/') })

test("a page this tab has not shown gets no sidebar before the app's own", () => {
  standIn()
  expect(sidebars()).toEqual([])
})

test("the next time it is drawn at once, and the app's element takes the same frame", async () => {
  appDraws()
  await nextPage()
  standIn()
  const [before] = sidebars()
  const frame = frameOf(before)
  const page = appDraws()
  await settled()
  expect(sidebars()).toEqual([page.firstElementChild])
  expect(frame).not.toBeNull()
  expect(frameOf(page.firstElementChild!)).toBe(frame)
  // Its state is the app's element's from now on.
  frame!.querySelector<HTMLElement>('[data-testid=sidebar-collapse]')!.click()
  await vi.waitFor(() => expect(page.firstElementChild!.hasAttribute('data-collapsed')).toBe(true))
  frame!.querySelector<HTMLElement>('[data-testid=sidebar-collapse]')!.click()
})

test('a page that no longer has a sidebar loses it after a while, and is remembered so', async () => {
  appDraws()
  await nextPage()
  vi.useFakeTimers()
  standIn()
  expect(sidebars()).toHaveLength(1)
  vi.advanceTimersByTime(10_000)
  expect(sidebars()).toEqual([])
  standIn()
  expect(sidebars()).toEqual([])
})

test('an app that draws its page in time keeps its sidebar, and is remembered with one', async () => {
  appDraws()
  await nextPage()
  vi.useFakeTimers()
  standIn()
  const page = appDraws()
  vi.advanceTimersByTime(10_000)
  expect(sidebars()).toEqual([page.firstElementChild])
  vi.useRealTimers()
  await nextPage()
  standIn()
  expect(sidebars()).toHaveLength(1)
})

test('the while starts once the page has loaded, however long that takes', async () => {
  appDraws()
  await nextPage()
  vi.useFakeTimers()
  const loading = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
  standIn()
  vi.advanceTimersByTime(60_000)
  expect(sidebars()).toHaveLength(1)
  loading.mockRestore()
  window.dispatchEvent(new Event('load'))
  vi.advanceTimersByTime(10_000)
  expect(sidebars()).toEqual([])
})

test('a browser that can move an element without redrawing it is asked to', async () => {
  // jsdom has no moveBefore; Chrome does, and it keeps the scroll position and the focus.
  const moveBefore = vi.fn(function (this: ShadowRoot, node: Node) { this.append(node) })
  Object.assign(ShadowRoot.prototype, { moveBefore })
  try {
    appDraws()
    await nextPage()
    standIn()
    const frame = frameOf(sidebars()[0])
    const page = appDraws()
    expect(moveBefore).toHaveBeenCalledOnce()
    expect(frameOf(page.firstElementChild!)).toBe(frame)
  } finally {
    delete (ShadowRoot.prototype as { moveBefore?: unknown }).moveBefore
  }
})
