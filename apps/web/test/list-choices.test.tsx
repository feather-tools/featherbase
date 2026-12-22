// choice-in-list: what the list-view scenarios leave out. Labels and a required
// column, the arrow keys, a refusal that is not a clash, bulk edit beside it,
// the phone cards and List And Record's cards.
import { tableHref } from 'shared'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, vi } from 'vitest'
import { grantRole } from 'server/test/fixtures'
import { test, expect, renderApp } from './pg-test'

type Admin = Parameters<typeof renderApp>[1]
const CHORE = 'Lc Chore'
const enc = encodeURIComponent
const STATUS = { column_name: 'status', label: 'Status', column_type: 'Choice', choices: 'Open\nWIP\nDone', in_list_view: true }

async function seed(admin: Admin, status: object = {}, extra: object[] = [], def: object = {}) {
  await admin.post('/api/table_def', {
    name: CHORE, id_pattern: 'prompt', title_column: 'title', ...def,
    columns: [{ column_name: 'title', label: 'Title', column_type: 'Data', in_list_view: true }, ...extra, { ...STATUS, ...status }],
  })
  for (const [row_id, title, s] of [['a', 'Buy milk', 'Open'], ['b', 'Send the invoice', 'Done']])
    await admin.post(`/api/table/${enc(CHORE)}`, { row_id, title, status: s })
}
const pick = (title: string) => screen.findByRole('combobox', { name: `Status of ${title}` }) as Promise<HTMLSelectElement>
const open = async (as: Admin) => { await renderApp(tableHref(CHORE), as); await pick('Buy milk') }
const stored = async (admin: Admin, id: string) => (await admin.get<{ status: string | null }>(`/api/table/${enc(CHORE)}/${id}`)).status

const realMatchMedia = window.matchMedia
afterEach(() => { window.matchMedia = realMatchMedia; vi.restoreAllMocks() })

test('the choices read under their labels, and a required column offers no blank', async ({ admin }) => {
  await seed(admin, { reqd: true, default_value: 'Open', choice_labels: { WIP: 'In progress' } })
  await open(admin)
  expect([...(await pick('Buy milk')).options].map((o) => [o.value, o.text])).toEqual([['Open', 'Open'], ['WIP', 'In progress'], ['Done', 'Done']])
})

test('a status that may be changed keeps its coloured chip, which follows the pick: grey while saving, then the new colour', async ({ admin }) => {
  await seed(admin)
  await open(admin)
  const chip = async (title: string) => (await pick(title)).parentElement!.querySelector('[data-chip]')
  // Open is live (green), Done is finished (grey), as the plain cell draws them.
  expect(await chip('Buy milk')).toHaveAttribute('data-chip', 'green')
  expect(await chip('Buy milk')).toHaveTextContent('Open')
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method === 'PATCH') await held
    return real(input, init)
  })
  fireEvent.change(await pick('Buy milk'), { target: { value: 'WIP' } })
  await waitFor(async () => expect(await chip('Buy milk')).toHaveTextContent('Saving…'))
  expect(await chip('Buy milk')).toHaveAttribute('data-chip', 'grey')
  release()
  await waitFor(async () => expect(await chip('Buy milk')).not.toHaveTextContent('Saving…'))
  expect(await chip('Buy milk')).toHaveTextContent('WIP')
  expect((await chip('Buy milk'))!.getAttribute('data-chip')).not.toMatch(/^(green|grey)$/)
})

test('a refused pick puts the old colour back', async ({ admin }) => {
  await seed(admin)
  await open(admin)
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method === 'PATCH') throw new TypeError('Failed to fetch')
    return real(input, init)
  })
  fireEvent.change(await pick('Buy milk'), { target: { value: 'Done' } })
  await screen.findByTestId('tick-refused')
  await waitFor(async () => expect((await pick('Buy milk')).parentElement!.querySelector('[data-chip]')).toHaveAttribute('data-chip', 'green'))
  expect(await pick('Buy milk')).toHaveValue('Open')
})

test('an arrow key opens the list instead of saving; a pick saves once, and a pick while it saves does nothing', async ({ admin }) => {
  await seed(admin)
  await open(admin)
  const shown = vi.fn()
  Object.defineProperty(HTMLSelectElement.prototype, 'showPicker', { value: shown, configurable: true })
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  let saves = 0
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method === 'PATCH') { saves++; await held }
    return real(input, init)
  })
  const milk = await pick('Buy milk')
  milk.focus()
  expect(fireEvent.keyDown(milk, { key: 'ArrowDown' })).toBe(false)
  expect(shown).toHaveBeenCalledOnce()
  expect(saves).toBe(0)
  fireEvent.change(milk, { target: { value: 'WIP' } })
  await waitFor(() => expect(milk).toHaveAttribute('aria-busy', 'true'))
  expect(milk).toHaveValue('WIP')
  fireEvent.change(milk, { target: { value: 'Done' } })
  expect(milk).toHaveValue('WIP')
  release()
  await waitFor(() => expect(milk).not.toHaveAttribute('aria-busy'))
  expect(saves).toBe(1)
  expect(await stored(admin, 'a')).toBe('WIP')
  delete (HTMLSelectElement.prototype as { showPicker?: unknown }).showPicker
})

test('a pick the server refuses goes back, with the reason and a link to the row', async ({ admin, createUser }) => {
  await seed(admin)
  await grantRole(admin, { role: 'Lc Reader', table: CHORE, can_read: true })
  const helper = await createUser({ email: 'helper@example.com', roles: ['Lc Reader'] })
  const share = await admin.post<{ row_id: string }>('/api/table/Share', { share_table: CHORE, share_name: 'a', person: helper.user, read: true, write: true })
  await open(helper)
  await waitFor(() => expect(screen.getAllByTestId('cell-status').map((c) => c.textContent)).toContain('Done'))
  // Their share ends while they have the list open.
  await admin.fetch(`/api/table/Share/${enc(share.row_id)}`, { method: 'DELETE' })
  fireEvent.change(await pick('Buy milk'), { target: { value: 'Done' } })
  const said = await screen.findByTestId('tick-refused')
  expect(said).toHaveTextContent(/^“Status” was not saved on Buy milk: .*permi/i)
  expect(within(said).getByRole('link', { name: 'Buy milk' })).toHaveAttribute('href', expect.stringContaining('/row/a'))
  await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Status of Buy milk' })).toBeNull())
  expect(await stored(admin, 'a')).toBe('Open')
})

test('picking rows and bulk edit work as before beside it', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await open(admin)
  await user.click(screen.getByRole('checkbox', { name: 'Select Buy milk' }))
  await user.selectOptions(await screen.findByTestId('bulk-edit-field'), 'status')
  const value = screen.getByTestId('bulk-edit-value')
  if (value instanceof HTMLSelectElement) await user.selectOptions(value, 'WIP')
  else await user.type(value, 'WIP')
  await user.click(screen.getByTestId('bulk-edit-apply'))
  await waitFor(async () => expect(await pick('Buy milk')).toHaveValue('WIP'))
  expect(await stored(admin, 'b')).toBe('Done')
})

describe('where a list is cards', () => {
  const FOUR = ['One', 'Two', 'Three', 'Four'].map((label) => ({ column_name: label.toLowerCase(), label, column_type: 'Data', in_list_view: true, default_value: label }))

  test('on a phone the status leads each card and is picked there', async ({ admin }) => {
    window.matchMedia = vi.fn((query: string) => ({ matches: query === '(width < 40rem)', media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
    await seed(admin, {}, FOUR)
    await open(admin)
    expect(screen.getAllByTestId('card-more')).toHaveLength(2)
    fireEvent.change(await pick('Buy milk'), { target: { value: 'WIP' } })
    await waitFor(async () => expect(await stored(admin, 'a')).toBe('WIP'))
  })

  test('List And Record: a pick on a card opens no record', async ({ admin }) => {
    await seed(admin, {}, FOUR.slice(0, 1), { queue: true })
    await open(admin)
    expect(screen.getAllByTestId('record-card')).toHaveLength(2)
    fireEvent.change(await pick('Buy milk'), { target: { value: 'WIP' } })
    await waitFor(async () => expect(await stored(admin, 'a')).toBe('WIP'))
    expect(screen.getAllByTestId('record-panel-empty')).toHaveLength(1)
  })
})
