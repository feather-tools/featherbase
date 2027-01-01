// #2001: a Lookup shows a column of the row a Reference points at, and a Count how many rows of a Table point here.
// The screens have nothing of their own for either: the Table's description gives each as the column it is drawn as,
// read-only. These tests are of what a person sees: the list, a row's form, the page an app places, and the Table's
// settings. Who may read what is the server's to decide, and its tests are apps/server/test/lookup-count-columns.test.ts.
//
// The made-up app is test-apps/worksite: a Project has a Client, a Client city (a Lookup of a choice), a Client since
// (a Lookup of a date), Tasks and Open tasks (Counts); a Task has a Client, a Lookup of its Project's Reference.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { rowHref, tableHref } from 'shared'
import { PlatformProvider, TableList, forgetOpens, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { afterEach, describe } from 'vitest'
import { test, expect, renderApp } from './pg-test'

type Admin = Parameters<typeof renderApp>[1]
const W = { timeout: 15_000 }
const PROJECT = 'worksite.project'
const TASK = 'worksite.task'

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  forgetOpens()
  history.replaceState(null, '', '/')
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** The app installed, with two clients, three projects (one with no client, and no tasks) and three tasks. */
async function worksite(admin: Admin) {
  expect(await discoverPackages([join(resolve('../..'), 'test-apps/worksite')])).toEqual([])
  await admin.post('/api/install_app', { name: 'worksite' })
  const add = async (table: string, row: Record<string, unknown>) => (await admin.post<{ row_id: string }>('/api/save_row', { table, row })).row_id
  const acme = await add('worksite.client', { client_name: 'Acme Builders', city: 'Kochi', since: '2024-03-05' })
  const zenith = await add('worksite.client', { client_name: 'Zenith Rail', city: 'Chennai', since: '2025-11-20' })
  const bridge = await add(PROJECT, { title: 'Harbour Bridge', client: acme })
  const depot = await add(PROJECT, { title: 'Metro Depot', client: zenith })
  await add(PROJECT, { title: 'Ring Road' })
  await add(TASK, { title: 'Survey', project: bridge, status: 'Open' })
  await add(TASK, { title: 'Soil test', project: bridge, status: 'Done' })
  await add(TASK, { title: 'Track plan', project: depot, status: 'Open' })
  return { acme, bridge }
}

const rowOf = (list: HTMLElement, title: string) =>
  within(list).getAllByRole('row').find((row) => within(row).queryByText(title))!
/** The names the list shows, in order: each row's first cell's record link. */
const titles = (list: HTMLElement) =>
  within(list).getAllByRole('row').map((row) => {
    const cell = row.querySelector('td[class*="sticky"]')
    return (cell?.querySelector('[data-row]') ?? cell)?.textContent?.trim()
  })

describe('the Admin list of a Table with a Lookup and a Count', () => {
  test('shows the linked row\'s value and the number on each row; empty with no link, 0 with nothing pointing here', async ({ admin }) => {
    await worksite(admin)
    await renderApp(tableHref(PROJECT), admin)
    const list = await screen.findByTestId('list-rows', {}, W)
    await within(list).findByText('Harbour Bridge', {}, W)
    // A Reference's name arrives after the rows.
    await within(list).findByText('Acme Builders', {}, W)
    await within(list).findByText('Zenith Rail', {}, W)
    // After the two the list leads with (the tick and the title): Client, Client city, Tasks, Open tasks.
    const cells = (title: string) => within(rowOf(list, title)).getAllByRole('cell').map((cell) => cell.textContent?.trim()).slice(-3)
    expect(cells('Harbour Bridge')).toEqual(['Kochi', '2', '1'])
    expect(cells('Metro Depot')).toEqual(['Chennai', '1', '1'])
    expect(cells('Ring Road')).toEqual(['', '0', '0'])
  })

  test('draws a Lookup of a choice as the choice, with nothing to pick: nobody changes one', async ({ admin }) => {
    await worksite(admin)
    await renderApp(tableHref(PROJECT), admin)
    const list = await screen.findByTestId('list-rows', {}, W)
    await within(list).findByText('Kochi', {}, W)
    expect(within(list).queryByTestId('pick-client_city')).not.toBeInTheDocument()
  })

  test('draws a Lookup of a Reference as a link to that record', async ({ admin }) => {
    const { acme } = await worksite(admin)
    await renderApp(tableHref(TASK), admin)
    const list = await screen.findByTestId('list-rows', {}, W)
    await within(list).findByText('Survey', {}, W)
    const client = await within(rowOf(list, 'Survey')).findByRole('link', { name: 'Acme Builders' }, W)
    expect(client).toHaveAttribute('href', rowHref('worksite.client', acme))
  })

  test('sorts by a Count from its heading', async ({ admin }) => {
    await worksite(admin)
    await renderApp(tableHref(PROJECT), admin)
    await within(await screen.findByTestId('list-rows', {}, W)).findByText('Harbour Bridge', {}, W)
    await userEvent.click(screen.getByTestId('col-tasks'))
    await waitFor(() => expect(titles(screen.getByTestId('list-rows'))).toEqual(['Ring Road', 'Metro Depot', 'Harbour Bridge']), W)
    await userEvent.click(screen.getByTestId('col-tasks'))
    await waitFor(() => expect(titles(screen.getByTestId('list-rows'))).toEqual(['Harbour Bridge', 'Metro Depot', 'Ring Road']), W)
  })
})

describe('the form of a row with a Lookup and a Count', () => {
  test('shows both, and neither can be typed in', async ({ admin }) => {
    const { bridge } = await worksite(admin)
    await renderApp(rowHref(PROJECT, bridge), admin)
    const field = (name: string) => document.querySelector<HTMLInputElement>(`[data-field="${name}"]`)!
    await waitFor(() => expect(field('client_city')).toHaveValue('Kochi'), W)
    expect(field('client_city')).toBeDisabled()
    expect(field('client_city')).toHaveAttribute('data-fieldtype', 'Choice')
    expect(field('tasks')).toHaveValue(2)
    expect(field('tasks')).toBeDisabled()
    expect(field('open_tasks')).toHaveValue(1)
    // A Lookup of a date is written as the instance writes a date, like any read-only date.
    expect(field('client_since')).toBeDisabled()
    expect(field('client_since').value).toMatch(/2024/)
  })

  test('the chips under the row\'s name are its own: the client\'s city is not the project\'s status', async ({ admin }) => {
    const { bridge } = await worksite(admin)
    await renderApp(rowHref(PROJECT, bridge), admin)
    await waitFor(() => expect(document.querySelector<HTMLInputElement>('[data-field="client_city"]')).toHaveValue('Kochi'), W)
    expect(screen.queryByTestId('record-status-chips')).toBeNull()
  })
})

describe('the list an app\'s page places', () => {
  test('shows the same values', async ({ admin }) => {
    await worksite(admin)
    history.replaceState(null, '', '/worksite/')
    localStorage.setItem('fc_token', admin.token!)
    signPageCallsAs({ storedSignIn: true })
    render(<PlatformProvider calls={pageCalls}><TableList table={PROJECT} /></PlatformProvider>)
    const list = await screen.findByTestId('table-list', {}, W)
    await within(list).findByText('Harbour Bridge', {}, W)
    const row = rowOf(within(list).getByTestId('list-rows'), 'Harbour Bridge')
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent?.trim())).toEqual(expect.arrayContaining(['Kochi', '2', '1']))
  })
})

describe('a Table\'s settings', () => {
  test('name a Lookup and a Count as what they are, with what each is worked out from', async ({ admin }) => {
    await worksite(admin)
    await renderApp(`${tableHref(PROJECT)}/settings`, admin)
    await screen.findByTestId('table-settings', {}, W)
    const columns = within(await screen.findByRole('region', { name: 'Columns' }, W))
    const row = (label: string) => columns.getAllByRole('row').find((r) => within(r).queryByRole('button', { name: label }))!
    await columns.findByRole('button', { name: 'Client city' }, W)
    expect(row('Client city')).toHaveTextContent('Lookup')
    expect(row('Client city')).toHaveTextContent('city of the row client points at')
    expect(row('Open tasks')).toHaveTextContent('Count')
    expect(row('Open tasks')).toHaveTextContent('how many worksite.task rows point here through project')
    // Nobody fills one in, so neither can be required.
    expect(columns.queryByTestId('column-reqd-client_city')).not.toBeInTheDocument()
    expect(columns.queryByTestId('column-reqd-tasks')).not.toBeInTheDocument()
    expect(columns.getByTestId('column-reqd-title')).toBeInTheDocument()
  })

  test('a Lookup of a choice offers no choices to edit, and stays a Lookup when its label is changed', async ({ admin }) => {
    await worksite(admin)
    await renderApp(`${tableHref(PROJECT)}/settings`, admin)
    await screen.findByTestId('table-settings', {}, W)
    await userEvent.click(await screen.findByTestId('column-open-client_city', {}, W))
    const pane = within(await screen.findByRole('complementary', { name: 'Client city' }, W))
    expect(pane.queryByLabelText('Choices')).not.toBeInTheDocument()
    expect(pane.queryByTestId('column-pane-reqd')).not.toBeInTheDocument()
    expect(pane.queryByTestId('column-pane-needs')).not.toBeInTheDocument()
    await userEvent.clear(pane.getByLabelText('Label'))
    await userEvent.type(pane.getByLabelText('Label'), 'City')
    await userEvent.click(pane.getByRole('button', { name: 'Save' }))
    await screen.findByTestId('column-pane-saved', {}, W)
    const described = await admin.get<{ columns: { column_name: string; label: string; worked_out?: string; column_type: string }[] }>(`/api/table/${encodeURIComponent(PROJECT)}:meta`)
    expect(described.columns.find((c) => c.column_name === 'client_city')).toMatchObject({ label: 'City', worked_out: 'Lookup', column_type: 'Choice' })
    const listed = await admin.get<{ data: Record<string, unknown>[] }>(`/api/table/${encodeURIComponent(PROJECT)}?fields=${encodeURIComponent(JSON.stringify(['row_id', 'client_city']))}&order_by=${encodeURIComponent('row_id asc')}`)
    expect(listed.data[0]).toMatchObject({ client_city: 'Kochi' })
  })
})
