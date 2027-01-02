// The loads of a JSON dataset (src/dataset-snapshot.ts, dataset-loads.ts): one
// active at a time, the miss that asks for the first one, and the registry as
// Tables. The dataset is the daily sales of the made-up warehouse, kept as
// JSON; read-only-copy.test.ts runs the same loader on copies.
import { afterAll, beforeAll, beforeEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { sql } from '../src/db'
import { runOneJob } from '../src/jobs'
import { LOAD_JOB, askFirstLoad } from '../src/dataset-loads'
import { activeSnapshot, pendingMisses } from '../src/dataset-snapshot'
import { expectStatus } from './fixtures'
import { makeQueuedJobsDue } from './jobs-due'
import { SALES, Warehouse, dailySales, install, load, removeFolders, writeApp } from './read-only-copy-app'

const warehouse = new Warehouse('dataset_loads')
const DAYS: [string, string, string][] = [['N1', '2026-10-01', '100.50'], ['N1', '2026-10-02', '20.25'], ['S1', '2026-10-01', '40.00']]

beforeAll(() => warehouse.create())
beforeEach(() => warehouse.sales(DAYS))
afterAll(async () => {
  await warehouse.drop()
  await removeFolders()
})

/** The daily sales kept as JSON: no row key, which is a copy's. */
const jsonSales = () => {
  const { rowKey: _, ...dataset } = dailySales(warehouse.schema, { store: 'json' })
  return dataset
}
const setup = async (admin: TestClient) => install(admin, await writeApp([jsonSales()]))
const waiting = () => sql`select row_id from background_job where method = ${LOAD_JOB} and job_status = 'queued' and payload->>'dataset' = ${SALES}`

describe('the loads of a dataset', () => {
  test('one is active after another load, and the earlier one is superseded', async ({ admin }) => {
    await setup(admin)
    const first = await load(SALES)
    const second = await load(SALES)
    expect(second).toMatchObject({ status: 'loaded', previous: first.snapshot, rows: 3 })
    expect(await sql`select row_id, state from dataset_snapshot where dataset = ${SALES} order by state`).toEqual([
      { row_id: second.snapshot, state: 'active' }, { row_id: first.snapshot, state: 'superseded' }])
  })

  test('only the last superseded one is kept, and an older one goes with its rows', async ({ admin }) => {
    await setup(admin)
    const first = await load(SALES)
    await load(SALES)
    await load(SALES)
    expect(await sql`select state from dataset_snapshot where dataset = ${SALES} and state = 'superseded'`).toHaveLength(1)
    expect(await sql`select 1 from app_dataset_row where snapshot_id = ${first.snapshot!}`).toHaveLength(0)
  })

  test('a half-made load is never read, and the next load ends it', async ({ admin }) => {
    await setup(admin)
    const good = await load(SALES)
    // A server that stops mid-load leaves exactly this.
    await sql`insert into dataset_snapshot (row_id, dataset, state, built_at) values ('half-made', ${SALES}, 'building', now())`
    await sql`insert into app_dataset_row (snapshot_id, row) values ('half-made', '{}'::jsonb)`
    expect((await activeSnapshot(SALES))?.row_id).toBe(good.snapshot)
    await load(SALES)
    expect(await sql`select state, error from dataset_snapshot where row_id = 'half-made'`).toEqual([
      { state: 'failed', error: 'interrupted: the server stopped during the load' }])
    expect(await sql`select 1 from app_dataset_row where snapshot_id = 'half-made'`).toHaveLength(0)
  })

  test('a load made under another version of the declaration is not read', async ({ admin }) => {
    await setup(admin)
    const made = await load(SALES)
    await sql`update dataset_snapshot set definition_version = 'retired' where row_id = ${made.snapshot!}`
    expect(await activeSnapshot(SALES)).toBeNull()
  })

  test('a dataset nobody declares does not load and has nothing to read', async ({ admin }) => {
    await setup(admin)
    await expect(load('copyproof.nothing')).rejects.toThrow('copyproof.nothing is not a dataset any installed app declares')
    expect(await activeSnapshot('copyproof.nothing')).toBeNull()
  })

  test('a load records what it cost and what caused it', async ({ admin }) => {
    await setup(admin)
    await load(SALES, { trigger: 'demand' })
    const made = await activeSnapshot(SALES)
    expect(made).toMatchObject({ triggered_by: 'demand', row_count: 3 })
    expect(made!.load_ms).toBeGreaterThanOrEqual(0)
    expect(made!.bytes).toBeGreaterThan(0)
  })
})

describe('the first reader asks for a load', () => {
  test('it is queued to run now, and the load closes the ask', async ({ admin }) => {
    await setup(admin)
    await askFirstLoad(SALES)
    expect(await waiting()).toHaveLength(1)
    expect(await pendingMisses()).toContain(SALES)
    await makeQueuedJobsDue()
    while (await runOneJob()) { /* all that is due */ }
    expect(await activeSnapshot(SALES)).toMatchObject({ row_count: 3, triggered_by: 'demand' })
    expect(await pendingMisses()).not.toContain(SALES)
  })

  test('many readers ask for one load, and each ask is counted', async ({ admin }) => {
    await setup(admin)
    for (let i = 0; i < 3; i++) await askFirstLoad(SALES)
    expect(await waiting()).toHaveLength(1)
    expect((await sql`select hits from dataset_miss where dataset = ${SALES}`).map((r) => Number(r.hits))).toEqual([3])
  })
})

describe('the registry as Tables (migration 0087)', () => {
  test('a System Manager reads the loads through the generic API; the rows are no Table', async ({ admin }) => {
    await setup(admin)
    const made = await load(SALES)
    const list = await admin.get<{ data: Record<string, unknown>[] }>(
      `/api/table/${encodeURIComponent('Dataset Snapshot')}?fields=${encodeURIComponent(JSON.stringify(['row_id', 'dataset', 'state', 'row_count']))}`)
    expect(list.data.find((r) => r.row_id === made.snapshot)).toMatchObject({ dataset: SALES, state: 'active', row_count: 3 })
    await expectStatus(await admin.fetch(`/api/table/${encodeURIComponent('App Dataset Row')}`), 404)
  })

  test('an ask is a Dataset Miss row the Admin can see', async ({ admin }) => {
    await setup(admin)
    await askFirstLoad(SALES)
    const list = await admin.get<{ data: Record<string, unknown>[] }>(
      `/api/table/${encodeURIComponent('Dataset Miss')}?fields=${encodeURIComponent(JSON.stringify(['dataset', 'hits']))}`)
    expect(list.data.find((r) => r.dataset === SALES)).toBeTruthy()
  })
})
