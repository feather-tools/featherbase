// #1891: what an app's page reports about one opening of a view, and that nothing it reports can get in the page's way.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VIEWING_AS_ATTRIBUTE, appClient, type OpenView } from '@featherbase/sdk'

const orders = appClient('orders', '1.2.0')
type Report = Record<string, unknown>
const reports = (): Report[] => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init!.body)))
const last = () => reports().at(-1)!
let state: DocumentVisibilityState = 'visible'
const turn = (to: DocumentVisibilityState) => { state = to; document.dispatchEvent(new Event('visibilitychange')) }
const wait = (seconds: number) => vi.advanceTimersByTime(seconds * 1000)
let open: OpenView | undefined
const start = () => (open = orders.openView('open-orders'))

beforeEach(() => {
  vi.useFakeTimers()
  state = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
})
afterEach(() => {
  open?.end()
  open = undefined
  document.documentElement.removeAttribute(VIEWING_AS_ATTRIBUTE)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('one opening of a view', () => {
  it('is told at once, when it is ready and when the page is left, by calls that outlive the page', () => {
    const view = start()
    wait(2)
    view.ready()
    wait(58)
    window.dispatchEvent(new Event('pagehide'))
    expect(reports()).toEqual([
      { app: 'orders', id: view.id, view: 'open-orders', report: 1, age: 0, visible: 0 },
      { app: 'orders', id: view.id, view: 'open-orders', report: 2, age: 2000, visible: 2000, ready: 2000, ready_by: 'said_ready' },
      { app: 'orders', id: view.id, view: 'open-orders', report: 3, age: 60_000, visible: 60_000, ready: 2000, ready_by: 'said_ready', ended: 60_000, ended_by: 'left' },
    ])
    expect(view.id).toMatch(/^[a-z0-9]{12}$/)
    expect(vi.mocked(fetch).mock.calls[0]).toEqual(['/api/app_views', expect.objectContaining({ method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': 'orders@1.2.0' } })])
  })

  it('does not count the time its tab was hidden', () => {
    start()
    wait(10)
    turn('hidden')
    expect(last()).toMatchObject({ hidden: 10_000, visible: 10_000 })
    wait(300)
    turn('visible')
    expect(last()).toMatchObject({ returned: 310_000, visible: 10_000 })
    wait(5)
    open!.end()
    expect(last()).toMatchObject({ visible: 15_000, ended: 315_000, ended_by: 'moved_on' })
  })

  it('closing a tab, which hides it first, keeps both times', () => {
    start()
    wait(4)
    turn('hidden')
    turn('hidden')
    window.dispatchEvent(new Event('pagehide'))
    expect(last()).toMatchObject({ report: 3, hidden: 4000, ended: 4000, ended_by: 'left', visible: 4000 })
  })

  it('coming back to a page the browser had kept takes the end away', () => {
    start()
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
    expect(last()).toHaveProperty('ended')
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(last()).toMatchObject({ report: 3, returned: 0 })
    expect(last()).not.toHaveProperty('ended')
    turn('visible')
    expect(reports()).toHaveLength(3)
  })

  it('opened in a hidden tab, is on screen only from when it is shown', () => {
    state = 'hidden'
    start()
    wait(20)
    turn('visible')
    wait(1)
    open!.end()
    expect(last()).toMatchObject({ visible: 1000 })
  })

  it("the view's own word replaces its frame's load, and otherwise the first ready counts", () => {
    const view = start()
    wait(1)
    view.ready('loaded')
    expect(last()).toMatchObject({ ready: 1000, ready_by: 'loaded' })
    wait(3)
    view.ready()
    expect(last()).toMatchObject({ ready: 4000, ready_by: 'said_ready' })
    wait(1)
    view.ready()
    view.ready('loaded')
    expect(reports()).toHaveLength(3)
  })

  it('nothing is heard once it is over', () => {
    const view = start()
    view.ready()
    view.end()
    view.end()
    view.ready()
    turn('hidden')
    window.dispatchEvent(new Event('pagehide'))
    expect(reports()).toHaveLength(3)
  })

  it('a blocked, refused or lost call never reaches the page', async () => {
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('blocked') }))
    expect(() => { start().ready(); open!.end() }).not.toThrow()
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(() => { start().ready(); open!.end() }).not.toThrow()
    await vi.runAllTimersAsync()
  })

  it('while viewing as someone, nothing is reported and the page works the same', () => {
    document.documentElement.setAttribute(VIEWING_AS_ATTRIBUTE, '')
    const view = start()
    view.ready()
    turn('hidden')
    view.end()
    expect(view.id).toMatch(/^[a-z0-9]{12}$/)
    expect(fetch).not.toHaveBeenCalled()
  })
})
