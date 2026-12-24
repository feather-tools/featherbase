// choice-in-list: what the list-view scenarios leave out. Labels and a required
// column, one save at a time, a refusal that is not a clash, bulk edit beside it,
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
const pick = (title: string) => screen.findByRole('button', { name: `Status of ${title}` })
/** Opens the row's menu and picks the choice with this label. */
const choose = async (title: string, label: string) => {
  fireEvent.click(await pick(title))
  fireEvent.click(await screen.findByRole('menuitem', { name: label }))
}
const open = async (as: Admin) => { await renderApp(tableHref(CHORE), as); await pick('Buy milk') }
const stored = async (admin: Admin, id: string) => (await admin.get<{ status: string | null }>(`/api/table/${enc(CHORE)}/${id}`)).status

const realMatchMedia = window.matchMedia
afterEach(() => { window.matchMedia = realMatchMedia; vi.restoreAllMocks() })

test('the choices read under their labels, and a required column offers no blank', async ({ admin }) => {
  await seed(admin, { reqd: true, default_value: 'Open', choice_labels: { WIP: 'In progress' } })
  await open(admin)
  fireEvent.click(await pick('Buy milk'))
  expect((await screen.findAllByRole('menuitem')).map((o) => o.textContent)).toEqual(['Open', 'In progress', 'Done'])
  // The one it has is marked.
  expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveAttribute('aria-current', 'true')
})

test('a status that may be changed keeps its coloured chip, which follows the pick: grey while saving, then the new colour', async ({ admin }) => {
  await seed(admin)
  await open(admin)
  const chip = async (title: string) => (await pick(title)).querySelector('[data-chip]')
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
  await choose('Buy milk', 'WIP')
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
  await choose('Buy milk', 'Done')
  await screen.findByTestId('tick-refused')
  await waitFor(async () => expect((await pick('Buy milk')).querySelector('[data-chip]')).toHaveAttribute('data-chip', 'green'))
  expect(await pick('Buy milk')).toHaveTextContent('Open')
})

test('a pick saves once: no menu opens while it saves, and picking the value it has saves nothing', async ({ admin }) => {
  await seed(admin)
  await open(admin)
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  let saves = 0
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method === 'PATCH') { saves++; await held }
    return real(input, init)
  })
  await choose('Buy milk', 'WIP')
  const milk = await pick('Buy milk')
  await waitFor(() => expect(milk).toHaveAttribute('aria-busy', 'true'))
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.click(milk)
  expect(screen.queryByRole('menu')).toBeNull()
  release()
  await waitFor(async () => expect(await pick('Buy milk')).not.toHaveAttribute('aria-busy'))
  expect(await stored(admin, 'a')).toBe('WIP')
  await choose('Buy milk', 'WIP')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(saves).toBe(1)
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
  await choose('Buy milk', 'Done')
  const said = await screen.findByTestId('tick-refused')
  expect(said).toHaveTextContent(/^“Status” was not saved on Buy milk: .*permi/i)
  expect(within(said).getByRole('link', { name: 'Buy milk' })).toHaveAttribute('href', expect.stringContaining('/row/a'))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Status of Buy milk' })).toBeNull())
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
  await waitFor(async () => expect(await pick('Buy milk')).toHaveTextContent('WIP'))
  expect(await stored(admin, 'b')).toBe('Done')
})

describe('where a list is cards', () => {
  const FOUR = ['One', 'Two', 'Three', 'Four'].map((label) => ({ column_name: label.toLowerCase(), label, column_type: 'Data', in_list_view: true, default_value: label }))

  test('on a phone the status leads each card and is picked there', async ({ admin }) => {
    window.matchMedia = vi.fn((query: string) => ({ matches: query === '(width < 40rem)', media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
    await seed(admin, {}, FOUR)
    await open(admin)
    expect(screen.getAllByTestId('card-more')).toHaveLength(2)
    await choose('Buy milk', 'WIP')
    await waitFor(async () => expect(await stored(admin, 'a')).toBe('WIP'))
  })

  test('List And Record: a pick on a card opens no record', async ({ admin }) => {
    await seed(admin, {}, FOUR.slice(0, 1), { queue: true })
    await open(admin)
    expect(screen.getAllByTestId('record-card')).toHaveLength(2)
    await choose('Buy milk', 'WIP')
    await waitFor(async () => expect(await stored(admin, 'a')).toBe('WIP'))
    expect(screen.getAllByTestId('record-panel-empty')).toHaveLength(1)
  })
})
