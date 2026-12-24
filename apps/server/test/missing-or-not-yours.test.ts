// #1740: what someone who may not reach a record is told, when it is there and when it is not: the same, "You don't have
// … permission" or, under a Data Scope, that it is outside what they may work with. Saving is also in save-row-missing-row.test.ts.
import { describe, expect } from 'vitest'
import { grantRole } from './fixtures'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { invalidateMeta } from '../src/meta'
import { test } from './pg-test'

const TABLE = 'Night Job'
const THERE = 'JOB-1'
const MISSING = 'JOB-9'
const STORE = 'Night Store'
const at = (id: string, suffix = '') => `/api/table/${encodeURIComponent(TABLE)}/${id}${suffix}`
const about = (path: string, id: string) => `/api/${path}/${encodeURIComponent(TABLE)}/${id}`
type Ask = (client: TestClient, id: string) => Promise<Response>
const send = (method: string, path: (id: string) => string, body?: (id: string) => unknown): Ask => (client, id) =>
  client.fetch(path(id), { method, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body(id)) } : {}) })
const form = (id: string) => {
  const data = new FormData()
  data.set('file', new File(['x'], 'x.txt', { type: 'text/plain' })); data.set('ref_table', TABLE); data.set('ref_name', id)
  return data
}
const NOW = '2026-01-01T00:00:00.000Z'

const WAYS: Record<string, Ask> = {
  'opening it': send('GET', at),
  'changing it': send('PATCH', at, () => ({ title: 'x', updated_at: NOW })),
  'deleting it': send('DELETE', (id) => `${at(id)}?updated_at=${NOW}`),
  'submitting it': send('POST', (id) => at(id, ':submit'), () => ({})),
  'cancelling it': send('POST', (id) => at(id, ':cancel'), () => ({})),
  'amending it': send('POST', (id) => at(id, ':amend'), () => ({})),
  'retiring it': send('POST', (id) => at(id, ':retire'), () => ({ reason: 'x' })),
  'renaming it': send('POST', (id) => at(id, ':rename'), () => ({ new_name: 'JOB-2' })),
  'a workflow step on it': send('POST', (id) => at(id, ':apply_workflow_action'), () => ({ action: 'Approve' })),
  'its workflow': send('GET', (id) => about('workflow', id)),
  'what may be done to it': send('GET', (id) => at(id, ':capabilities')),
  'its connections': send('GET', (id) => at(id, ':connections')),
  'its activity': send('GET', (id) => about('activity', id)),
  'its tags': send('GET', (id) => about('tags', id)),
  'tagging it': send('POST', () => '/api/tags', (id) => ({ table: TABLE, row_id: id, tag: 'late' })),
  'its assignments': send('GET', (id) => about('assignments', id)),
  'assigning it': send('POST', () => '/api/assign', (id) => ({ table: TABLE, row_id: id, assign_to: 'Administrator' })),
  'its shares': send('GET', (id) => about('shares', id)),
  'sharing it': send('POST', () => '/api/shares', (id) => ({ table: TABLE, row_id: id, person: 'Administrator', may: 'view' })),
  'starring it': send('PUT', () => '/api/stars', (id) => ({ table: TABLE, row_id: id })),
  'following it': send('POST', (id) => `${about('conversation', id)}/follow`, () => ({ mode: 'Following' })),
  'commenting on it': send('POST', () => '/api/save_row', (id) => ({ table: 'Comment', row: { ref_table: TABLE, ref_name: id, content: 'x' } })),
  'attaching a file to it': (client, id) => client.fetch('/api/upload_file', { method: 'POST', body: form(id) }),
  'printing it': send('GET', (id) => about('print', id)),
}
async function jobs(admin: TestClient) {
  await admin.post('/api/table_def', { name: STORE, id_pattern: 'prompt', columns: [{ column_name: 'city', column_type: 'Data' }] })
  for (const row_id of ['STORE-A', 'STORE-B']) await admin.post('/api/save_row', { table: STORE, row: { row_id } })
  await admin.post('/api/table_def', { name: TABLE, id_pattern: 'prompt', is_submittable: true, columns: [
    { column_name: 'title', column_type: 'Data' }, { column_name: 'stage', column_type: 'Choice', choices: 'Open\nApproved' },
    { column_name: 'store', column_type: 'Reference', reference_table: STORE },
    { column_name: 'open_to_all', column_type: 'Check' }] })
  await admin.post('/api/save_row', { table: TABLE, row: { row_id: THERE, title: 'Paint the hall', stage: 'Open', store: 'STORE-B' } })
  await admin.post('/api/save_row', { table: 'Workflow', row: { row_id: 'Night Job Steps', ref_table: TABLE, is_active: true, state_field: 'stage',
    states: [{ state: 'Open' }, { state: 'Approved' }], transitions: [{ state: 'Open', action: 'Approve', next_state: 'Approved', allowed: 'All' }] } })
  // May comment and upload in general, so what answers is the record and not the comment or the file.
  await grantRole(admin, { role: 'Remarker', table: ['Comment', 'File'], can_read: true, can_create: true })
  // Not `create`: someone who may choose a new record's id learns which are taken by choosing one.
  const all = { can_read: true, can_write: true, can_delete: true, can_submit: true, can_cancel: true, can_amend: true }
  await grantRole(admin, { role: 'Night Lead', table: TABLE, ...all })
  await grantRole(admin, { role: 'Night Owner', table: TABLE, ...all, own_rows_only: true })
  await grantRole(admin, { role: 'Night Chief', table: TABLE, ...all })
}

/** Who may not reach the record, by what keeps it from them. */
const STRANGERS: Record<string, (admin: TestClient, createUser: CreateUserFn) => Promise<TestClient>> = {
  'no rights': (_, createUser) => createUser({ roles: ['Remarker'] }),
  'their own records only': (_, createUser) => createUser({ roles: ['Remarker', 'Night Owner'] }),
  'a Data Scope': async (admin, createUser) => {
    const asha = await createUser({ roles: ['Remarker', 'Night Lead'] })
    await admin.post('/api/save_row', { table: 'Data Scope', row: { person: asha.user, allow_table: STORE, for_value: 'STORE-A' } })
    return asha
  },
  // Kept from everyone but the person who made it, a System Manager included.
  'a private Table': async (_, createUser) => {
    await sql`update table_def set access_policy = ${sql.json({ version: 1, roles: ['Night Chief'], shared_column: 'open_to_all' })} where name = ${TABLE}`
    invalidateMeta(TABLE)
    return createUser({ roles: ['System Manager'] })
  },
}

/** The whole answer, with the id the person sent taken out: what is left must not say which of the two it was. */
async function told(client: TestClient, ask: Ask, id: string) {
  const response = await ask(client, id)
  // Two failures of the server are alike too, and say nothing.
  expect(response.status).toBeLessThan(500)
  return { status: response.status, body: (await response.text()).replaceAll(id, '<id>') }
}

describe('someone who may not reach a record is told the same whether or not it is there', () => {
  for (const [kind, someone] of Object.entries(STRANGERS))
    for (const [way, ask] of Object.entries(WAYS))
      test(`${kind}: ${way}`, async ({ admin, createUser }) => {
        await jobs(admin)
        const stranger = await someone(admin, createUser)
        const missing = await told(stranger, ask, MISSING)
        expect(missing).toEqual(await told(stranger, ask, THERE))
        expect(missing.body).not.toMatch(/STORE|not found/)
      })
})

test('a Data Scope refusal is one sentence that does not say what the record holds', async ({ admin, createUser }) => {
  await jobs(admin)
  const asha = await STRANGERS['a Data Scope']!(admin, createUser)
  // Someone saving a record is told which value of theirs is refused.
  await admin.post('/api/save_row', { table: TABLE, row: { row_id: 'JOB-3', title: 'Fix the gate', stage: 'Open', store: 'STORE-A' } })
  const mine = await asha.get<{ updated_at: string }>(at('JOB-3'))
  const moved = await asha.fetch(at('JOB-3'), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ store: 'STORE-B', updated_at: mine.updated_at }) })
  expect(await moved.json()).toMatchObject({ error: { message: 'Night Store STORE-B is outside your permitted values' } })
  const refused = { error: { type: 'PermissionError', message: 'This Night Job is outside what you may work with.' } }
  expect(JSON.parse((await told(asha, WAYS['opening it']!, THERE)).body)).toEqual(refused)
  expect(JSON.parse((await told(asha, WAYS['changing it']!, THERE)).body)).toEqual(refused)
})

test('someone who may read every record is told that one is not there', async ({ admin, createUser }) => {
  await jobs(admin)
  const lead = await createUser({ roles: ['Night Lead'] })
  for (const way of ['opening it', 'deleting it', 'submitting it', 'renaming it', 'its activity'])
    expect(await told(lead, WAYS[way]!, MISSING), way).toMatchObject({ status: 404, body: expect.stringContaining('Night Job <id> not found') })
})

test('a comment on a record, and a row of its lists, are refused alike whether or not they are there', async ({ admin, createUser }) => {
  await jobs(admin)
  await admin.post('/api/table_def', { name: 'Night Tool', kind: 'sub_table', columns: [{ column_name: 'tool', column_type: 'Data' }] })
  await admin.post('/api/table_def', { name: 'Night Kit', id_pattern: 'prompt', columns: [
    { column_name: 'store', column_type: 'Reference', reference_table: STORE },
    { column_name: 'tools', column_type: 'Sub-table', row_table: 'Night Tool' }] })
  await admin.post('/api/save_row', { table: 'Night Kit', row: { row_id: 'KIT-1', store: 'STORE-B', tools: [{ tool: 'Brush' }] } })
  const tool = (await admin.get<{ tools: { row_id: string }[] }>('/api/table/Night%20Kit/KIT-1')).tools[0]!.row_id
  const note = (await admin.post<{ row_id: string }>('/api/save_row', { table: 'Comment', row: { ref_table: TABLE, ref_name: THERE, content: 'Wet paint' } })).row_id
  await grantRole(admin, { role: 'Night Lead', table: ['Night Kit', 'Night Tool'], can_read: true })
  await grantRole(admin, { role: 'Remarker', table: 'Comment', can_delete: true })
  const asha = await STRANGERS['a Data Scope']!(admin, createUser)
  const answer = async (table: string, id: string, method: string) => {
    const response = await asha.fetch(`/api/table/${encodeURIComponent(table)}/${id}`, { method })
    expect(response.status, `${method} ${table}`).toBeLessThan(500)
    return { status: response.status, body: await response.text() }
  }
  for (const [table, id, method] of [['Night Tool', tool, 'GET'], ['Comment', note, 'GET'], ['Comment', note, 'DELETE']] as const) {
    const there = await answer(table, id, method)
    expect(there.status, `${method} ${table}`).toBe(403)
    expect(await answer(table, 'nothing-here', method), `${method} ${table}`).toEqual(there)
  }
})
