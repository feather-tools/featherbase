// tables-and-fields (#2001): a column that shows a linked row's value, and one that counts the rows that link here.
// The server decides all of it, so its scenarios are proven here; the cases behind each are in
// ../lookup-count-columns.test.ts.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { patchDoc, test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { expectRefused, grantRole, makeTable, tableRef } from '../fixtures'

const scenario = scenarioFor(test, 'tables-and-fields')
const CLIENT = tableRef('Sc Client')
const PROJECT = tableRef('Sc Project')
const TASK = tableRef('Sc Task')
type Row = Record<string, unknown>

const PROJECT_COLUMNS = [
  { column_name: 'title', column_type: 'Data' },
  { column_name: 'client', column_type: 'Reference', reference_table: CLIENT.name },
]
const CITY = { column_name: 'client_city', column_type: 'Lookup', lookup_reference: 'client', lookup_column: 'city' }
const TASKS = { column_name: 'tasks', column_type: 'Count', count_table: TASK.name, count_reference: 'project' }
const OPEN_TASKS = { ...TASKS, column_name: 'open_tasks', count_filters: [['status', '=', 'Open']] }

async function tables(admin: TestClient, projectColumns: object[]) {
  await makeTable(admin, { name: CLIENT.name, id_pattern: 'prompt', columns: ['city'] })
  await makeTable(admin, { name: PROJECT.name, id_pattern: 'prompt', title_column: 'title', columns: PROJECT_COLUMNS })
  await makeTable(admin, { name: TASK.name, columns: [
    'title', { column_name: 'project', column_type: 'Reference', reference_table: PROJECT.name }, { column_name: 'status', column_type: 'Choice', choices: 'Open\nDone' }] })
  await admin.put(PROJECT.defUrl, { columns: [...PROJECT_COLUMNS, ...projectColumns] })
}
const client = (admin: TestClient, row_id: string, city: string) => admin.post(CLIENT.url, { row_id, city })
const project = (admin: TestClient, row_id: string, client?: string) => admin.post(PROJECT.url, { row_id, title: row_id, client })
const task = (as: TestClient, project: string, status = 'Open') => as.post(TASK.url, { project, status, title: 'A task' })
const projects = async (as: TestClient, fields: string[], more: Row = {}) =>
  (await as.get<{ data: Row[] }>(PROJECT.listUrl({ fields: ['row_id', ...fields], order_by: 'row_id asc', ...more }))).data
const shown = (rows: Row[], id: string) => rows.find((row) => row.row_id === id)!
const change = async (as: TestClient, url: string, values: Row) => patchDoc(as, url, { ...values, updated_at: (await as.get<Row>(url)).updated_at })

describe('tables-and-fields: a column worked out from another table', () => {
  scenario("The project shows its client's city", async ({ admin }, step) => {
    let rows: Row[] = []
    await step('the project "Harbour Bridge" links to the client "Acme", whose city is "Kochi"', async () => {
      await tables(admin, [CITY])
      await client(admin, 'Acme', 'Kochi')
      await project(admin, 'Harbour Bridge', 'Acme')
      await project(admin, 'Ring Road')
    })
    await step("projects have a column that shows their client's city", async () =>
      expect((await admin.get<{ columns: Row[] }>(PROJECT.metaUrl)).columns.find((c) => c.column_name === 'client_city')).toMatchObject({ worked_out: 'Lookup', read_only: true }))
    await step('the user opens the list of projects', async () => { rows = await projects(admin, ['client_city']) })
    await step('"Harbour Bridge" shows the city "Kochi"', () => expect(shown(rows, 'Harbour Bridge').client_city).toBe('Kochi'))
    await step('once Acme\'s city is changed to "Chennai", "Harbour Bridge" shows "Chennai"', async () => {
      await change(admin, CLIENT.rowUrl('Acme'), { city: 'Chennai' })
      rows = await projects(admin, ['client_city'])
      expect(shown(rows, 'Harbour Bridge').client_city).toBe('Chennai')
    })
    await step('a project with no client shows no city', () => expect(shown(rows, 'Ring Road').client_city).toBeNull())
    await step('a save that sends a city for "Harbour Bridge" leaves it showing "Chennai"', async () => {
      await change(admin, PROJECT.rowUrl('Harbour Bridge'), { client_city: 'Madurai' })
      expect((await admin.get<Row>(PROJECT.rowUrl('Harbour Bridge'))).client_city).toBe('Chennai')
    })
  })

  scenario('The project shows three tasks, two of them open', async ({ admin }, step) => {
    let row: Row = {}
    await step('the project "Harbour Bridge" has three tasks, two of them open', async () => {
      await tables(admin, [TASKS, OPEN_TASKS])
      await project(admin, 'Harbour Bridge')
      await project(admin, 'Ring Road')
      for (const status of ['Open', 'Open', 'Done']) await task(admin, 'Harbour Bridge', status)
    })
    await step('projects have a column that counts their tasks and one that counts their open tasks', async () =>
      expect((await admin.get<{ columns: Row[] }>(PROJECT.metaUrl)).columns.filter((c) => c.worked_out === 'Count')).toHaveLength(2))
    await step('the user opens the project "Harbour Bridge"', async () => { row = await admin.get<Row>(PROJECT.rowUrl('Harbour Bridge')) })
    await step('it shows 3 tasks and 2 open tasks', () => expect(row).toMatchObject({ tasks: 3, open_tasks: 2 }))
    await step('a project with no tasks shows 0 of each', async () =>
      expect(await admin.get<Row>(PROJECT.rowUrl('Ring Road'))).toMatchObject({ tasks: 0, open_tasks: 0 }))
  })

  scenario('The city stays empty for someone who may not read clients', async ({ admin, createUser }, step) => {
    let coordinator!: TestClient
    let rows: Row[] = []
    await step('the project "Harbour Bridge" links to the client "Acme", whose city is "Kochi"', async () => {
      await tables(admin, [CITY])
      await client(admin, 'Acme', 'Kochi')
      await project(admin, 'Harbour Bridge', 'Acme')
    })
    await step("projects have a column that shows their client's city", async () =>
      expect(shown(await projects(admin, ['client_city']), 'Harbour Bridge').client_city).toBe('Kochi'))
    await step('a coordinator who may read projects but not clients', async () => {
      await grantRole(admin, { role: 'Sc Coordinator', table: PROJECT.name, can_read: true })
      coordinator = await createUser({ roles: ['Sc Coordinator'] })
    })
    await step('the coordinator opens the list of projects', async () => { rows = await projects(coordinator, ['title', 'client_city']) })
    await step('"Harbour Bridge" shows no city', () => expect(rows).toEqual([{ row_id: 'Harbour Bridge', title: 'Harbour Bridge', client_city: null }]))
  })

  scenario("The coordinator's count holds only their own tasks", async ({ admin, createUser }, step) => {
    let coordinator!: TestClient
    let rows: Row[] = []
    await step('the project "Harbour Bridge" has three tasks, one of them the coordinator\'s', async () => {
      await tables(admin, [TASKS])
      await project(admin, 'Harbour Bridge')
      await grantRole(admin, { role: 'Sc Coordinator', table: PROJECT.name, can_read: true })
      await grantRole(admin, { role: 'Sc Coordinator', table: TASK.name, can_read: true, can_create: true, own_rows_only: true })
      coordinator = await createUser({ roles: ['Sc Coordinator'] })
      await task(admin, 'Harbour Bridge')
      await task(admin, 'Harbour Bridge')
      await task(coordinator, 'Harbour Bridge')
    })
    await step('projects have a column that counts their tasks', async () =>
      expect(shown(await projects(admin, ['tasks']), 'Harbour Bridge').tasks).toBe(3))
    await step('a coordinator who may read projects, and only their own tasks', async () =>
      expect((await coordinator.get<{ total: number }>(TASK.url)).total).toBe(1))
    await step('the coordinator opens the list of projects', async () => { rows = await projects(coordinator, ['tasks']) })
    await step('"Harbour Bridge" shows 1 task', () => expect(shown(rows, 'Harbour Bridge').tasks).toBe(1))
  })

  scenario('Projects in Kochi, busiest first', async ({ admin }, step) => {
    let rows: Row[] = []
    await step('the projects "Harbour Bridge" and "Ring Road" link to clients in "Kochi", and "Metro Depot" to a client in "Chennai"', async () => {
      await tables(admin, [CITY, TASKS])
      await client(admin, 'Acme', 'Kochi')
      await client(admin, 'Bharat', 'Kochi')
      await client(admin, 'Zenith', 'Chennai')
      await project(admin, 'Harbour Bridge', 'Acme')
      await project(admin, 'Ring Road', 'Bharat')
      await project(admin, 'Metro Depot', 'Zenith')
    })
    await step('"Ring Road" has more tasks than "Harbour Bridge"', async () => {
      for (const of of ['Ring Road', 'Ring Road', 'Harbour Bridge', 'Metro Depot', 'Metro Depot', 'Metro Depot']) await task(admin, of)
    })
    await step('the user filters the projects to the city "Kochi", most tasks first', async () => {
      rows = await projects(admin, ['tasks'], { filters: [['client_city', '=', 'Kochi']], order_by: 'tasks desc' })
    })
    await step('the list shows "Ring Road", then "Harbour Bridge"', () => expect(rows.map((row) => row.row_id)).toEqual(['Ring Road', 'Harbour Bridge']))
  })

  scenario('A city column through a column that is not a link', async ({ admin }, step) => {
    let refusal!: Awaited<ReturnType<typeof expectRefused>>
    await step('projects have a text column "title"', () => tables(admin, []))
    await step('a builder adds a column that shows the city of the row "title" links to', async () => {
      refusal = await expectRefused(admin.put(PROJECT.defUrl, { columns: [...PROJECT_COLUMNS, { ...CITY, lookup_reference: 'title' }] }), 417)
    })
    await step('the table is not saved', async () =>
      expect((await admin.get<{ columns: Row[] }>(PROJECT.metaUrl)).columns.map((c) => c.column_name)).toEqual(['title', 'client']))
    await step('the builder is told "title" is not a link column of projects', () =>
      expect(JSON.stringify(refusal.fields)).toContain('title is not a Reference column of Sc Project'))
  })
})
