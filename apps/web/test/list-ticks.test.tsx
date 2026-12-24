// tick-in-list: what the five list-view scenarios leave out. A refused save
// that is not a clash, bulk edit beside the ticks, the keyboard, two clicks in
// a row, the phone cards, List And Record's cards, and an unmarked column.
import { tableHref } from 'shared'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, vi } from 'vitest'
import { grantRole } from 'server/test/fixtures'
import { test, expect, renderApp } from './pg-test'

type Admin = Parameters<typeof renderApp>[1]
const CHORE = 'Lt Chore'
const enc = encodeURIComponent

async function seed(admin: Admin, extra: object[] = [], def: object = {}) {
  await admin.post('/api/table_def', {
    name: CHORE, id_pattern: 'prompt', title_column: 'title', ...def,
    columns: [
      { column_name: 'title', label: 'Title', column_type: 'Data', in_list_view: true },
      ...extra,
      { column_name: 'done', label: 'Done', column_type: 'Check', in_list_view: true },
    ],
  })
  for (const [row_id, title, done] of [['a', 'Buy milk', false], ['b', 'Send the invoice', true]])
    await admin.post(`/api/table/${enc(CHORE)}`, { row_id, title, done })
}
const open = async (as: Admin) => {
  await renderApp(tableHref(CHORE), as)
  await tick('Buy milk')
}
const tick = (title: string) => screen.findByRole('checkbox', { name: `Done: ${title}` })
const done = async (admin: Admin, id: string) => (await admin.get<{ done: boolean }>(`/api/table/${enc(CHORE)}/${id}`)).done

const realMatchMedia = window.matchMedia
afterEach(() => { window.matchMedia = realMatchMedia; vi.restoreAllMocks() })

test('Space ticks it, and it keeps the keyboard; a click while it saves does nothing', async ({ admin }) => {
  const user = userEvent.setup()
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
  const milk = await tick('Buy milk')
  milk.focus()
  await user.keyboard(' ')
  await waitFor(() => expect(milk).toHaveAttribute('aria-busy', 'true'))
  expect(milk).toBeChecked()
  await user.keyboard(' ')
  expect(milk).toBeChecked()
  release()
  await waitFor(() => expect(milk).not.toHaveAttribute('aria-busy'))
  expect(milk).toHaveFocus()
  expect(saves).toBe(1)
  expect(await done(admin, 'a')).toBe(true)
})

test('tick, then untick at once: the second save carries the version the first one made', async ({ admin }) => {
  await seed(admin)
  await open(admin)
  // The list is not loaded again, so only the first save's own answer can bring the new version.
  const real = globalThis.fetch
  let lists = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (String(input).startsWith(`/api/table/${enc(CHORE)}?`) && String(input).includes('writable') && ++lists) return new Promise<Response>(() => {})
    return real(input, init)
  })
  fireEvent.click(await tick('Buy milk'))
  await waitFor(() => expect(lists).toBe(1))
  expect(await tick('Buy milk')).toBeChecked()
  fireEvent.click(await tick('Buy milk'))
  await waitFor(async () => expect(await done(admin, 'a')).toBe(false))
  await waitFor(() => expect(lists).toBe(2))
  expect(screen.queryByTestId('tick-refused')).toBeNull()
})

test('a save the server refuses goes back, with the reason and a link to the row; the next tick clears it', async ({ admin, createUser }) => {
  await seed(admin)
  await grantRole(admin, { role: 'Lt Reader', table: CHORE, can_read: true })
  const helper = await createUser({ email: 'helper@example.com', roles: ['Lt Reader'] })
  const shares = await Promise.all(['a', 'b'].map((share_name) =>
    admin.post<{ row_id: string }>('/api/table/Share', { share_table: CHORE, share_name, person: helper.user, read: true, write: true })))
  await open(helper)
  // Their share of the first chore ends while they have the list open.
  await admin.fetch(`/api/table/Share/${enc(shares[0].row_id)}`, { method: 'DELETE' })
  fireEvent.click(await tick('Buy milk'))
  const said = await screen.findByTestId('tick-refused')
  expect(said).toHaveTextContent(/^“Done” was not saved on Buy milk: .*permi/i)
  expect(within(said).getByRole('link', { name: 'Buy milk' })).toHaveAttribute('href', expect.stringContaining('/row/a'))
  // The list loads again: the tick is as it was, and greyed now.
  await waitFor(async () => expect(await tick('Buy milk')).toBeDisabled())
  expect(await tick('Buy milk')).not.toBeChecked()
  fireEvent.click(await tick('Send the invoice'))
  await waitFor(() => expect(screen.queryByTestId('tick-refused')).toBeNull())
  await waitFor(async () => expect(await done(admin, 'b')).toBe(false))
})

test('two ticks on one row before the first one shows are one save', async ({ admin }) => {
  await seed(admin, [{ column_name: 'paid', label: 'Paid', column_type: 'Check', in_list_view: true }])
  await open(admin)
  const real = globalThis.fetch
  let saves = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => { if (init?.method === 'PATCH') saves++; return real(input, init) })
  const milk = await tick('Buy milk')
  const paid = await screen.findByRole('checkbox', { name: 'Paid: Buy milk' })
  act(() => { milk.click(); paid.click() })
  await waitFor(async () => expect(await done(admin, 'a')).toBe(true))
  expect(saves).toBe(1)
  await waitFor(() => expect(milk).not.toHaveAttribute('aria-busy'))
})

test('a refusal about another column names it as the list does', async ({ admin }) => {
  const place = { column_name: 'place', label: 'Where To', column_type: 'Data' }
  await seed(admin, [place])
  await open(admin)
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => (init?.method === 'PATCH'
    ? Response.json({ error: { type: 'ValidationError', message: 'Not saved', fields: { place: 'say where before it is done' } } }, { status: 417 }) : real(input, init)))
  fireEvent.click(await tick('Buy milk'))
  expect(await screen.findByTestId('tick-refused')).toHaveTextContent('Not saved — Where To: say where before it is done')
})

test('a save that never reached the server goes back and says so', async ({ admin }) => {
  await seed(admin)
  await open(admin)
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method === 'PATCH') throw new TypeError('Failed to fetch')
    return real(input, init)
  })
  fireEvent.click(await tick('Buy milk'))
  expect(await screen.findByTestId('tick-refused')).toHaveTextContent('the server could not be reached')
  expect(await tick('Buy milk')).not.toBeChecked()
})

test('picking rows and bulk edit work as before beside the ticks', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await open(admin)
  await user.click(screen.getByRole('checkbox', { name: 'Select Buy milk' }))
  expect(await tick('Buy milk')).not.toBeChecked()
  await user.selectOptions(await screen.findByTestId('bulk-edit-field'), 'done')
  await user.type(screen.getByTestId('bulk-edit-value'), 'yes')
  await user.click(screen.getByTestId('bulk-edit-apply'))
  await waitFor(async () => expect(await tick('Buy milk')).toBeChecked())
  expect(await done(admin, 'a')).toBe(true)
})

test('#1623: every yes/no column is a tick, and the square box only picks the row', async ({ admin }) => {
  await seed(admin, [{ column_name: 'paid', label: 'Paid', column_type: 'Check', in_list_view: true, default_value: '1' }])
  await open(admin)
  expect(await screen.findByRole('checkbox', { name: 'Paid: Buy milk' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Select Buy milk' })).not.toBeChecked()
  expect(screen.queryAllByTestId('cell-paid')).toEqual([])
})

describe('where a list is cards', () => {
  const FOUR = ['One', 'Two', 'Three', 'Four'].map((label) => ({ column_name: label.toLowerCase(), label, column_type: 'Data', in_list_view: true, default_value: label }))

  test('on a phone the tick is on every card, never behind "N more"', async ({ admin }) => {
    window.matchMedia = vi.fn((query: string) => ({ matches: query === '(width < 40rem)', media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
    await seed(admin, FOUR)
    await open(admin)
    expect(screen.getAllByTestId('card-more')).toHaveLength(2)
    fireEvent.click(await tick('Buy milk'))
    await waitFor(async () => expect(await done(admin, 'a')).toBe(true))
    expect(await tick('Send the invoice')).toBeChecked()
  })

  test('List And Record shows it on every card, and a tick opens no record', async ({ admin }) => {
    await seed(admin, FOUR, { queue: true })
    await open(admin)
    expect(screen.getAllByTestId('record-card')).toHaveLength(2)
    fireEvent.click(await tick('Buy milk'))
    await waitFor(async () => expect(await done(admin, 'a')).toBe(true))
    expect(screen.getAllByTestId('record-panel-empty')).toHaveLength(1)
  })
})
