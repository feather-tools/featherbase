// The document a runtime page is drawn in (#1410, src/page-frame), told what to do over its port as the shell tells
// it. No server: what a page reads and saves is in runtime-page.test.tsx. jsdom loads no script file and runs no module,
// so a test says for the browser that one has finished.
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PAGE_READY } from 'shared'
import type { FromFrame, FromShell, PageOpening } from '../src/page-frame/protocol'
import { startPage } from '../src/page-frame/start'

/** The window jsdom runs a page's scripts in, which is not the one Vitest gives a test. */
const pageWindow = (globalThis as unknown as { jsdom: { window: Window & Record<string, unknown> } }).jsdom.window

let root: HTMLElement
let heard: FromFrame[]
let shell: MessagePort
let stop: () => void

beforeEach(() => {
  root = document.body.appendChild(document.createElement('main'))
  heard = []
  const channel = new MessageChannel()
  shell = channel.port1
  shell.onmessage = ({ data }) => heard.push(data)
  stop = startPage(channel.port2, root)
})
afterEach(() => {
  vi.useRealTimers()
  stop()
  shell.close()
  root.remove()
  delete document.documentElement.dataset.theme
  history.replaceState(null, '', '/')
})

const tell = (message: FromShell) => shell.postMessage(message)
const open = (html: string, more: Partial<PageOpening> = {}) =>
  tell({ say: 'page', page: { html, title: 'Reorder Plan', search: '', theme: 'light', facts: { me: 'asha', today: '2026-12-24' }, ...more } })
const said = <K extends FromFrame['say']>(say: K) => heard.filter((each): each is Extract<FromFrame, { say: K }> => each.say === say)
const ran = () => pageWindow.dispatchEvent(new (pageWindow as unknown as { Event: typeof Event }).Event('featherbase-script-ran'))

test('a page\'s scripts run in the order they are written, each after the one before it has finished', async () => {
  open(`<p id="log"></p>
    <script type="application/json">{"not":"run"}</script>
    <script>document.getElementById('log').append('first ')</script>
    <script src="/library.js" data-kept="yes"></script>
    <script type="module">/* a module */</script>
    <script>document.getElementById('log').append('last')</script>`)
  await waitFor(() => expect(root.querySelector('#log')).toHaveTextContent('first'))
  const library = await waitFor(() => {
    const script = root.querySelector<HTMLScriptElement>('script[src]')!
    expect(script.onload).toEqual(expect.any(Function))
    return script
  })
  expect(library.dataset.kept).toBe('yes')
  expect(root.querySelector('#log')).not.toHaveTextContent('last')
  library.dispatchEvent(new Event('load'))
  await waitFor(() => expect(root.querySelector('script[type="module"]')).toHaveTextContent('featherbase-script-ran'))
  expect(root.querySelector('#log')).not.toHaveTextContent('last')
  ran()
  await waitFor(() => expect(root.querySelector('#log')).toHaveTextContent('first last'))
  expect(said('problem')).toEqual([])
})

test('a script that has not finished after 10 seconds is told, and the rest of the page goes on', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  open('<p id="log"></p><script src="/slow.js"></script><script>document.getElementById("log").append("went on")</script>')
  await vi.waitFor(() => expect(root.querySelector<HTMLScriptElement>('script[src]')?.onload).toEqual(expect.any(Function)))
  vi.advanceTimersByTime(9_999)
  expect(said('problem')).toEqual([])
  vi.advanceTimersByTime(1)
  await vi.waitFor(() => expect(root.querySelector('#log')).toHaveTextContent('went on'))
  await vi.waitFor(() => expect(said('problem')).toEqual([{ say: 'problem', message: 'A script on this page has not finished after 10 seconds. The scripts after it were started without it.' }]))
})

test('the page\'s own class is on the document, and its theme follows the shell\'s', async () => {
  open('<body class="wide"><p>Plan</p></body>', { theme: 'dark' })
  await waitFor(() => expect(root).toHaveClass('wide'))
  expect(document.documentElement.dataset.theme).toBe('dark')
  tell({ say: 'theme', theme: 'light' })
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'))
})

test('the buttons a page marks for the header are told to the shell, again when one changes, and pressed from there', async () => {
  open('<button data-header data-primary>Plan All</button><p>Nothing planned</p>')
  await waitFor(() => expect(said('header').at(-1)).toEqual({ say: 'header', actions: [{ label: 'Plan All', primary: true, disabled: false }] }))
  const button = root.querySelector('button')!
  button.addEventListener('click', () => { root.querySelector('p')!.textContent = 'All planned' })
  tell({ say: 'press', action: 0 })
  await waitFor(() => expect(root.querySelector('p')).toHaveTextContent('All planned'))
  button.disabled = true
  await waitFor(() => expect(said('header').at(-1)!.actions).toEqual([{ label: 'Plan All', primary: true, disabled: true }]))
  button.firstChild!.textContent = 'Planned'
  await waitFor(() => expect(said('header').at(-1)!.actions).toEqual([{ label: 'Planned', primary: true, disabled: true }]))
  button.remove()
  await waitFor(() => expect(said('header').at(-1)!.actions).toEqual([]))
})

test('a link opens in the shell; one within the page, to an address or a download, is the browser\'s', async () => {
  open(`<a href="/featherbase/admin">Home</a> <a href="https://example.test/" target="_blank">Elsewhere</a>
    <a href="#totals">Totals</a> <a href="mailto:asha@example.test">Write</a> <a href="/plan.csv" download>Plan</a> <p>No link</p>`)
  await screen.findByText('Home')
  for (const link of ['Totals', 'Write', 'Plan', 'No link']) expect(fireEvent.click(screen.getByText(link)), link).toBe(true)
  expect(fireEvent.click(screen.getByText('Home'))).toBe(false)
  fireEvent.click(screen.getByText('Home'), { metaKey: true })
  fireEvent.click(screen.getByText('Elsewhere'))
  await waitFor(() => expect(said('open')).toEqual([
    { say: 'open', href: '/featherbase/admin', newTab: false },
    { say: 'open', href: '/featherbase/admin', newTab: true },
    { say: 'open', href: 'https://example.test/', newTab: true },
  ]))
})

test('a browser\'s notice about layout is not a mistake of the page\'s; what its script throws is', async () => {
  const thrown = (message: string, error?: unknown) => {
    const event = new (pageWindow as unknown as { ErrorEvent: typeof ErrorEvent }).ErrorEvent('error', { message, error })
    pageWindow.dispatchEvent(event)
  }
  open('<p>Plan</p>')
  await screen.findByText('Plan')
  thrown('ResizeObserver loop completed with undelivered notifications.')
  thrown('Uncaught', new TypeError('rows is not a list'))
  await waitFor(() => expect(said('problem')).toEqual([{ say: 'problem', message: 'TypeError: rows is not a list' }]))
})

test('a tag that is moved is not drawn twice, and one taken off the page is cleared', async () => {
  open('<fb-list></fb-list><section></section>')
  expect(await screen.findByRole('alert')).toHaveTextContent('<fb-list>: needs table')
  const tag = root.querySelector('fb-list')!
  root.querySelector('section')!.append(tag)
  await Promise.resolve()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  tag.remove()
  await waitFor(() => expect(tag).toBeEmptyDOMElement())
})

test('a tag missing what it needs says so in its place, and draws as soon as a script gives it', async () => {
  open('<fb-form></fb-form><fb-record table="Reorder Line">Notebook</fb-record>')
  await waitFor(() => expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual(['<fb-form>: needs table', '<fb-record>: needs table and row']))
  expect(said('problem').map((each) => each.message)).toEqual(expect.arrayContaining(['<fb-form>: needs table', '<fb-record>: needs table and row']))
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => Response.json(String(path).includes('versions') ? [] : { readable: [] }))
  root.querySelector('fb-record')!.setAttribute('row', 'LINE-1')
  await waitFor(() => expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual(['<fb-form>: needs table']))
  expect(root.querySelector('fb-record')).toHaveTextContent(/^Notebook$/)
})

test('the empty document starts drawing only for the shell it is framed in, once', async () => {
  const posted = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {})
  await import('../src/page-frame/main')
  expect(posted).toHaveBeenCalledWith(PAGE_READY, location.origin)
  const hello = (more: MessageEventInit) => window.dispatchEvent(Object.assign(new MessageEvent('message', { data: PAGE_READY, origin: location.origin, source: window.parent, ...more })))
  const { port1, port2 } = new MessageChannel()
  const second = new MessageChannel()
  hello({ origin: 'https://elsewhere.test', ports: [port2] })
  hello({ ports: [] })
  hello({ ports: [port2] })
  hello({ ports: [second.port2] })
  const answers: FromFrame[] = []
  port1.onmessage = ({ data }) => answers.push(data)
  const facts = { me: 'asha', today: '2026-12-24' }
  port1.postMessage({ say: 'page', page: { html: '<p>From the shell</p>', title: 'Plan', search: '', theme: 'light', facts } } satisfies FromShell)
  await screen.findByText('From the shell')
  second.port1.postMessage({ say: 'page', page: { html: '<p>From another</p>', title: 'Plan', search: '', theme: 'light', facts } } satisfies FromShell)
  await waitFor(() => expect(answers).toContainEqual({ say: 'header', actions: [] }))
  expect(screen.queryByText('From another')).toBeNull()
  port1.close(); second.port1.close()
  document.body.replaceChildren()
})
