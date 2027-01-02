// person-line (#1810) on screen, in the real Admin against the real server: a person already chosen on a record, and one
// already linked, read as they did when they were being chosen. The rest runs on the server
// (apps/server/test/scenarios/person-line.test.ts). Made-up people.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { rm } from 'node:fs/promises'
import { afterEach } from 'vitest'
import { rowHref, tableSlug } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from 'server/src/db'
import { describingApp, said } from 'server/test/describing-app'
import { grantRole, makePerson, makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { expect, renderApp, test } from '../pg-test'

const scenario = scenarioFor(test, 'person-line')
const LONG = { timeout: 15_000 }
const directories: string[] = []
afterEach(async () => {
  said().answer = undefined
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

/** Arun Prakash, whose app of staff says his code, job and store. */
async function arunAtLakeside(admin: TestClient) {
  const arun = await makePerson({ full_name: 'Arun Prakash', email: 'arun@example.test' })
  await makeTable(admin, { name: 'Lw Store', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  await admin.post('/api/save_row', { table: 'Lw Store', row: { row_id: 'lk', title: 'Lakeside' } })
  directories.push(await describingApp(admin))
  said().answer = (persons) => persons.map((person) => person === arun
    ? { person, status: 'current', code: 'KL-RR-0001', jobs: [{ job: 'Staff', site: { table: 'Lw Store', id: 'lk', name: 'Lakeside' } }] } : { person, status: 'none' })
  return arun
}
const LINE = 'Arun Prakash · KL-RR-0001 · Staff at Lakeside'

scenario('A person already chosen on a record', async ({ admin, createUser }, step) => {
  let task!: string, arun!: string, reader!: TestClient
  const lead = () => screen.findByRole('combobox', { name: /lead/i }, LONG)
  const open = async (who: TestClient) => { document.body.innerHTML = ''; await renderApp(`/featherbase/admin/table/${tableSlug('Lw Task')}/row/${task}`, who) }
  await step('a Task whose lead is Arun Prakash, code KL-RR-0001, who is Staff at Lakeside', async () => {
    arun = await arunAtLakeside(admin)
    await makeTable(admin, { name: 'Lw Task', title_column: 'title', columns: ['title', { column_name: 'lead', column_type: 'Reference', reference_table: 'Person' }] })
    task = (await admin.post<{ row_id: string }>('/api/save_row', { table: 'Lw Task', row: { title: 'Count shelf 4', lead: arun } })).row_id
  })
  await step('a System Manager opens the Task', () => open(admin))
  await step('its lead reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"', async () => {
    const box = await lead()
    await waitFor(() => expect(box).toHaveValue(LINE), LONG)
  })
  await step("someone who may not read people's records opens the Task", async () => {
    await grantRole(admin, { role: 'Lw Reader', table: 'Lw Task', can_read: true, can_write: true })
    reader = await createUser({ email: 'asha-lw@example.test', roles: ['Lw Reader'] })
    await open(reader)
  })
  await step('its lead reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"', async () => {
    const box = await lead()
    await waitFor(() => expect(box).toHaveValue(LINE), LONG)
  })
  await step('his own record stays closed to them', async () => expect((await reader.fetch(`/api/table/Person/${arun}`)).status).toBe(403))
}, 60_000)

scenario('Add someone from outside in one go', async ({ admin }, step) => {
  await step('a System Manager adding a person', async () => {
    directories.push(await describingApp(admin))
    await renderApp('/featherbase/admin/table/person/new', admin)
    await userEvent.type(await screen.findByLabelText('Email', {}, LONG), 'farah@example.test')
  })
  await step('they fill in "Farah Sheikh", Group Company, Managing Director and Lakeside Fashions, and save once', async () => {
    await userEvent.type(screen.getByLabelText('Full Name'), 'Farah Sheikh')
    await userEvent.selectOptions(screen.getByLabelText('External label'), 'Group Company')
    await userEvent.type(screen.getByLabelText('Position'), 'Managing Director')
    await userEvent.type(screen.getByLabelText('Company'), 'Lakeside Fashions')
    await userEvent.click(screen.getByTestId('form-save'))
    await screen.findByTestId('person-standing', {}, LONG)
  })
  await step('the record keeps all three', async () => {
    expect(await sql`select external_label, external_position, external_company from person where email = 'farah@example.test'`)
      .toMatchObject([{ external_label: 'Group Company', external_position: 'Managing Director', external_company: 'Lakeside Fashions' }])
  })
  await step('her page still offers them', async () => {
    await waitFor(() => expect(screen.getByLabelText('External label')).toHaveValue('Group Company'), LONG)
    expect(screen.getByLabelText('Position')).toHaveValue('Managing Director')
    expect(screen.getByLabelText('Company')).toHaveValue('Lakeside Fashions')
  })
}, 60_000)

scenario("The managing director's brother", async ({ admin, createUser }, step) => {
  const LINE = 'Brother of the managing director; based in the Kochi office'
  let ravi!: TestClient, before: unknown
  const may = async () => [(await ravi.get<{ roles: string[] }>('/api/whoami')).roles, (await ravi.fetch('/api/table/Person')).status]
  await step('Ravi Kumar, who is not on the staff list', async () => {
    ravi = await createUser({ email: 'ravi@example.test', fullName: 'Ravi Kumar' })
    directories.push(await describingApp(admin))
    said().answer = (persons) => persons.map((person) => ({ person, status: 'none' }))
    before = await may()
  })
  await step(`a System Manager writes "${LINE}" as his Description and saves`, async () => {
    await renderApp(rowHref('Person', ravi.user!), admin)
    await userEvent.type(await screen.findByLabelText('Description', {}, LONG), LINE)
    await userEvent.click(screen.getByTestId('form-save'))
  })
  await step('his record reads that line under his name', async () => {
    expect(await screen.findByTestId('person-description', {}, LONG)).toHaveTextContent(LINE)
    expect(screen.getByTestId('person-standing').compareDocumentPosition(screen.getByTestId('person-description')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await sql`select description from person where row_id = ${ravi.user!}`).toEqual([{ description: LINE }])
  })
  await step('someone looking for "ravi" still reads "Ravi Kumar · External"', async () =>
    expect((await admin.get<{ people: { label: string }[] }>('/api/people/pick?q=ravi')).people.map((p) => p.label)).toEqual(['Ravi Kumar · External']))
  await step('he may do nothing he could not do before', async () => expect(await may()).toEqual(before))
}, 60_000)

test('a linked MotherDuck account shows who its person is, the name a link to them, before and once linked', async ({ admin }) => {
  const arun = await arunAtLakeside(admin)
  await sql`insert into motherduck_account (row_id, username, account_status, service_account, person) values ('md-1', 'arun', 'Active', false, null), ('md-2', 'arun_p', 'Active', false, ${arun})`
  await renderApp('/featherbase/admin/link-motherduck-accounts?account=md-1', admin)
  const page = await screen.findByTestId('link-motherduck-accounts', {}, LONG)
  const offered = async () => within((await within(page).findAllByTestId('md-candidate', {}, LONG))[0]!).findByTestId('person-label', {}, LONG)
  await waitFor(async () => { const label = await offered(), meta = within(label).getByTestId('person-meta').textContent!; expect(`${label.textContent!.replace(meta, '')} · ${meta}`).toBe(LINE) }, LONG)
  await userEvent.click(within(page).getByRole('radio', { name: 'Arun Prakash' }))
  await userEvent.type(within(page).getByRole('textbox', { name: 'Reason' }), 'He says so')
  await userEvent.click(within(page).getByRole('button', { name: 'Link To Arun Prakash' }))
  const linked = await within(page).findByRole('rowgroup', { name: 'Linked' }, LONG)
  await waitFor(() => expect(within(linked).getAllByTestId('row')).toHaveLength(2), LONG)
  await userEvent.click(within(linked).getAllByTestId('row')[1]!)
  await waitFor(async () => { const label = await offered(), meta = within(label).getByTestId('person-meta').textContent!; expect(`${label.textContent!.replace(meta, '')} · ${meta}`).toBe(LINE) }, LONG)
  expect(within(await offered()).getByRole('link')).toHaveAttribute('href', rowHref('Person', arun))
})

scenario("The line under a record's title", async ({ admin, createUser }, step) => {
  let task!: string, arun!: string, reader!: TestClient
  const open = async (who: TestClient, path = `/row/${task}`) => { document.body.innerHTML = ''; await renderApp(`/featherbase/admin/table/${tableSlug('Lh Task')}${path}`, who) }
  /** The person under the title, once named: the line, its hover words, and where it leads. */
  const under = async (area: HTMLElement) => {
    const person = await within(area).findByTestId('linked-person', undefined, LONG)
    await waitFor(() => expect(person).toHaveTextContent(/^Arun Prakash/), LONG)
    return { reads: person.textContent, hover: person.title, leads: within(person).queryByRole('link')?.getAttribute('href') ?? null }
  }
  const header = () => screen.findByRole('region', { name: 'Connections' }, LONG)
  await step('a Task whose lead is Arun Prakash, code KL-RR-0001, who is Staff at Lakeside', async () => {
    arun = await arunAtLakeside(admin)
    await makeTable(admin, { name: 'Lh Task', title_column: 'title', columns: ['title', { column_name: 'lead', column_type: 'Reference', reference_table: 'Person' }] })
    task = (await admin.post<{ row_id: string }>('/api/save_row', { table: 'Lh Task', row: { title: 'Count shelf 4', lead: arun } })).row_id
  })
  await step('a System Manager opens the Task', () => open(admin))
  await step(`the line under its title reads "${LINE}", a link to his record`, async () => {
    expect(await under(await header())).toEqual({ reads: LINE, hover: LINE, leads: rowHref('Person', arun) })
  })
  await step("someone who may not read people's records opens the Task", async () => {
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Lh Reader' } })
    await grantRole(admin, { role: 'Lh Reader', table: 'Lh Task', can_read: true })
    reader = await createUser({ email: 'reader-lh@example.test', roles: ['Lh Reader'] })
    await open(reader)
  })
  await step(`the line under its title reads "${LINE}", and is no link`, async () => {
    expect(await under(await header())).toEqual({ reads: LINE, hover: LINE, leads: null })
  })
  await step('they open the Task in the panel beside its list', async () => {
    await open(reader, '')
    const line = (await within(await screen.findByTestId('list-rows', undefined, LONG)).findByRole('link', { name: 'Count shelf 4' }, LONG)).closest('tr')!
    await userEvent.click(within(line).getAllByRole('cell').at(-1)!)
  })
  await step('the panel reads the same, and is no link', async () => {
    expect(await under(await screen.findByTestId('record-chips', undefined, LONG))).toEqual({ reads: LINE, hover: LINE, leads: null })
  })
}, 60_000)
