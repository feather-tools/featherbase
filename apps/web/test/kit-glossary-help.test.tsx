// #1674: the kit's "?" alone, with a made-up platform: which terms it finds, and what it does when it finds none.
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GlossaryHelp, PlatformProvider, PlatformRefusal, forgetOpens, thisPageIsTheAdmin, type PlatformCalls } from '@featherbase/ui-kit'

const term = (id: string, name: string, more: object = {}) => ({
  id, term: name, app: null, appTitle: null, definition: `What ${name} means.`, examples: [], avoid: [], describes: [], picture: null,
  editedHere: false, appWordingChanged: false, ...more,
})
const terms = [
  term('t1', 'Site', { app: 'shelves' }), term('t2', 'Site', { app: 'orders', definition: 'Where an order goes.' }),
  term('t3', 'Shelf', { describes: [{ table: 'Shelf', column: null, columnLabel: null }] }),
]
const platform = (glossary: () => Promise<unknown>) =>
  ({ get: vi.fn((path: string) => (path === '/api/glossary' ? glossary() : Promise.resolve({ capabilities: { admin: false } }))) }) as unknown as PlatformCalls
const draw = async (calls: PlatformCalls, node: React.ReactNode) => {
  render(<PlatformProvider calls={calls}>{node}</PlatformProvider>)
  await act(async () => { await new Promise((done) => setTimeout(done, 0)) })
}
const offered = () => screen.queryAllByRole('button').map((b) => b.getAttribute('aria-label'))

afterEach(() => { cleanup(); vi.unstubAllGlobals(); forgetOpens(); thisPageIsTheAdmin() })

it('finds a word whatever its case, a Table by the term that describes it, and one app\'s term when named', async () => {
  const calls = platform(async () => ({ terms }))
  await draw(calls, <><GlossaryHelp word=" shelf " /><GlossaryHelp table="Shelf" /><GlossaryHelp table="Shelf" column="depth" /></>)
  expect(offered()).toEqual(['What is Shelf?', 'What is Shelf?'])
  // One read for every "?" on the page.
  expect(calls.get).toHaveBeenCalledTimes(1)
  cleanup()
  thisPageIsTheAdmin(false)
  await draw(calls, <GlossaryHelp word="Site" app="orders" />)
  await userEvent.click(screen.getByRole('button', { name: 'What is Site?' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Where an order goes.')
})

it('shows nothing, and no error, while the glossary is read, when it is refused and when it cannot be loaded', async () => {
  for (const glossary of [() => new Promise(() => {}), async () => { throw new PlatformRefusal('Not permitted to read the glossary', 403) }, async () => { throw new Error('offline') }]) {
    await draw(platform(glossary), <p data-testid="word">Site<GlossaryHelp word="Site" /></p>)
    expect(screen.getByTestId('word').innerHTML).toBe('Site')
    cleanup()
  }
})

it('the term\'s name is a link for someone who may open it, and plain text for someone who may not', async () => {
  const open = async (tables: string[]) => {
    forgetOpens()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ tables })))
    await draw(platform(async () => ({ terms })), <GlossaryHelp word="Shelf" />)
    await userEvent.click(screen.getByRole('button'))
    return screen.findByRole('dialog', { name: 'Shelf' })
  }
  const name = await within(await open(['Glossary Term'])).findByRole('link', { name: 'Shelf' })
  expect(name).toHaveAttribute('href', '/featherbase/admin/table/glossary-term/row/t3')
  // From an app's page it opens in a new tab: what the person was typing there stays.
  const opened = vi.spyOn(window, 'open').mockReturnValue(null)
  await userEvent.click(name)
  expect(opened).toHaveBeenCalledWith('/featherbase/admin/table/glossary-term/row/t3', '_blank', 'noopener')
  opened.mockRestore()
  cleanup()
  const help = await open([])
  expect(within(help).queryByRole('link', { name: 'Shelf' })).toBeNull()
  expect(within(help).getByText('Shelf')).toBeInTheDocument()
})

it('opens inside the dialog it is pressed in, and Escape closes the help, not the dialog', async () => {
  const escaped = vi.fn()
  await draw(platform(async () => ({ terms })), <dialog open data-testid="form" onKeyDown={escaped}><GlossaryHelp word="Shelf" /></dialog>)
  const form = screen.getByTestId('form')
  await userEvent.click(within(form).getByRole('button', { name: 'What is Shelf?' }))
  // A modal dialog covers the page and makes the rest of it unusable, so the help must be in it.
  expect(within(form).getByRole('dialog', { name: 'Shelf' })).toBeInTheDocument()
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  act(() => { screen.getByRole('button', { name: 'What is Shelf?' }).dispatchEvent(escape) })
  expect(escape.defaultPrevented).toBe(true)
  expect(escaped).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog', { name: 'Shelf' })).toBeNull()
})

it('in a label around its field, the word still ticks the field, and the "?" and its help never do; the keyboard opens it', async () => {
  await draw(platform(async () => ({ terms })), <label>On a shelf <GlossaryHelp word="Shelf" /><input type="checkbox" /></label>)
  const box = screen.getByRole('checkbox')
  const help = screen.getByRole('button', { name: 'What is Shelf?' })
  await userEvent.click(screen.getByText('On a shelf'))
  expect(box).toBeChecked()
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(help)
  await userEvent.click(screen.getByText('What Shelf means.'))
  expect(box).toBeChecked()
  await userEvent.keyboard('{Escape}')
  expect(help).toHaveFocus()
  for (const key of ['{Enter}', ' ']) {
    await userEvent.keyboard(key)
    expect(screen.getByRole('dialog', { name: 'Shelf' })).toBeInTheDocument()
    await userEvent.keyboard(key)
    expect(screen.queryByRole('dialog')).toBeNull()
  }
})
