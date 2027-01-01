// #1702, from its audit: a save that carries `updated_at` changes a row the caller has read, the way the Admin's form
// and the SDK's `save` send it. If that row was deleted meanwhile it is refused as not found, as a PATCH is, and nothing
// comes back. A save without `updated_at` still makes the row or changes it, which imports and scripts rely on.
import { describe, expect } from 'vitest'
import { test } from './pg-test'
import { createUserWithRole } from './fixtures'
import { saveDoc } from '../src/document'

const TABLE = 'Save Job'
const rowUrl = (id: string) => `/api/table/${encodeURIComponent(TABLE)}/${encodeURIComponent(id)}`
const answer = async (response: Response) => ({ status: response.status, body: await response.json() })
const save = (client: { fetch: (path: string, init?: RequestInit) => Promise<Response> }, row: Record<string, unknown>) =>
  client.fetch('/api/save_row', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: TABLE, row }) })

async function jobTable(admin: { post: <T>(path: string, body: unknown) => Promise<T> }) {
  await admin.post('/api/table_def', { name: TABLE, id_pattern: 'prompt', columns: [
    { column_name: 'title', column_type: 'Data', in_list_view: true }, { column_name: 'stage', column_type: 'Data' }] })
  return admin.post<{ updated_at: string }>('/api/save_row', { table: TABLE, row: { row_id: 'JOB-1', title: 'Paint the hall', stage: 'Open' } })
}

describe('a save of a row the caller read, after it was deleted', () => {
  // #1966: a plain Delete keeps the row, so the row that is gone is one taken back as if it had never been.
  test('taken back as if it had never been, is refused as not found, and the row does not come back', async ({ admin }) => {
    const read = await jobTable(admin)
    expect((await admin.fetch(`${rowUrl('JOB-1')}?as_if_never=1&updated_at=${encodeURIComponent(read.updated_at)}`, { method: 'DELETE' })).status).toBe(200)
    const refused = await answer(await save(admin, { row_id: 'JOB-1', title: 'Paint the hall', stage: 'Done', updated_at: read.updated_at }))
    expect(refused).toMatchObject({ status: 404, body: { error: { type: 'NotFoundError' } } })
    expect((await admin.fetch(rowUrl('JOB-1'))).status).toBe(404)
  })

  // #1966: a deleted row is kept, so the save is of a row changed since it was read. It stays deleted, as it was.
  test('deleted and kept, is refused as changed since, and the row stays deleted', async ({ admin }) => {
    const read = await jobTable(admin)
    expect((await admin.fetch(`${rowUrl('JOB-1')}?updated_at=${encodeURIComponent(read.updated_at)}`, { method: 'DELETE' })).status).toBe(200)
    const refused = await answer(await save(admin, { row_id: 'JOB-1', title: 'Paint the hall', stage: 'Done', updated_at: read.updated_at }))
    expect(refused).toMatchObject({ status: 409, body: { error: { type: 'ConflictError' } } })
    const kept = await answer(await admin.fetch(rowUrl('JOB-1')))
    expect(kept).toMatchObject({ status: 200, body: { stage: 'Open', retired_by: 'Administrator' } })
    expect(kept.body.retired_at).not.toBeNull()
  })

  test('someone who may not write gets the same answer as for a row that is there', async ({ admin, createUser }) => {
    const read = await jobTable(admin)
    const reader = await createUserWithRole(admin, createUser, { role: 'Save Job Reader', table: TABLE, can_read: true })
    const there = await answer(await save(reader, { row_id: 'JOB-1', stage: 'Done', updated_at: read.updated_at }))
    const missing = await answer(await save(reader, { row_id: 'JOB-GONE', stage: 'Done', updated_at: read.updated_at }))
    expect(missing.status).toBe(there.status)
    expect(missing.body.error.type).toBe(there.body.error.type)
    expect(missing.body.error.message).toBe(there.body.error.message)
  })
})

describe('a change to a row that is not there, by someone who may change every row they reach', () => {
  test('is not found; under a Data Scope it is refused as any row outside the scope is', async ({ admin, createUser }) => {
    const read = await jobTable(admin)
    await admin.post('/api/save_row', { table: TABLE, row: { row_id: 'JOB-2', title: 'Fix the door' } })
    const writer = await createUserWithRole(admin, createUser, { role: 'Save Job Writer', table: TABLE, can_read: true, can_write: true })
    expect((await save(writer, { row_id: 'JOB-GONE', stage: 'Done', updated_at: read.updated_at })).status).toBe(404)
    await admin.post('/api/save_row', { table: 'Data Scope', row: { person: writer.user, allow_table: TABLE, for_value: 'JOB-2' } })
    const there = await answer(await save(writer, { row_id: 'JOB-1', stage: 'Done', updated_at: read.updated_at }))
    const missing = await answer(await save(writer, { row_id: 'JOB-GONE', stage: 'Done', updated_at: read.updated_at }))
    expect(there.status).toBe(403)
    expect(missing).toMatchObject({ status: 403, body: { error: { type: there.body.error.type } } })
  })

  test('an update that names no row is refused, and makes none', async ({ admin }) => {
    await jobTable(admin)
    await expect(saveDoc(TABLE, { title: 'Fix the door' }, 'Administrator', 'update')).rejects.toMatchObject({ type: 'NotFoundError' })
    expect((await admin.get<{ total: number }>(`/api/table/${encodeURIComponent(TABLE)}`)).total).toBe(1)
  })
})

describe('a save without updated_at', () => {
  test('still makes a row that is not there', async ({ admin }) => {
    await jobTable(admin)
    expect((await save(admin, { row_id: 'JOB-2', title: 'Fix the door' })).status).toBe(201)
    expect((await admin.fetch(rowUrl('JOB-2'))).status).toBe(200)
  })

  test('a save with updated_at still changes a row that is there', async ({ admin }) => {
    const read = await jobTable(admin)
    expect((await save(admin, { row_id: 'JOB-1', stage: 'Done', updated_at: read.updated_at })).status).toBe(201)
  })
})

// Review of #1715: on a Table whose ids are generated, a save naming a row that is not there was answered "not found"
// before any permission check, so it told "missing" from "not yours". Both now get the same answer.
describe('a save naming a missing row on a Table with generated ids', () => {
  const GENERATED = 'Save Note'
  const saveNote = (client: { fetch: (path: string, init?: RequestInit) => Promise<Response> }, row: Record<string, unknown>) =>
    client.fetch('/api/save_row', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: GENERATED, row }) })

  test('someone who may not write gets the same answer as for a row that is there', async ({ admin, createUser }) => {
    await admin.post('/api/table_def', { name: GENERATED, columns: [{ column_name: 'title', column_type: 'Data', in_list_view: true }] })
    const note = await admin.post<{ row_id: string }>('/api/save_row', { table: GENERATED, row: { title: 'Ring the plumber' } })
    const reader = await createUserWithRole(admin, createUser, { role: 'Save Note Reader', table: GENERATED, can_read: true })
    const there = await answer(await saveNote(reader, { row_id: note.row_id, title: 'Ring the electrician' }))
    const missing = await answer(await saveNote(reader, { row_id: 'NOTE-NEVER', title: 'Ring the electrician' }))
    expect(there.status).toBe(403)
    expect(missing.status).toBe(there.status)
    expect(missing.body.error.type).toBe(there.body.error.type)
    expect(missing.body.error.message).toBe(there.body.error.message)
  })

  test('someone who may reach every row is still told it is not found', async ({ admin }) => {
    await admin.post('/api/table_def', { name: GENERATED, columns: [{ column_name: 'title', column_type: 'Data' }] })
    const refused = await answer(await saveNote(admin, { row_id: 'NOTE-NEVER', title: 'Ring the electrician' }))
    expect(refused).toMatchObject({ status: 404, body: { error: { type: 'NotFoundError' } } })
  })
})

// Fable review of #1738: the refusal must not depend on what is sent, nor on how the Table names its rows.
describe('what someone who may not change a record is told does not depend on whether it is there', () => {
  type Client = Parameters<typeof save>[0]
  const columns = [{ column_name: 'title', column_type: 'Data', in_list_view: true }, { column_name: 'qty', column_type: 'Int' }, { column_name: 'stage', column_type: 'Data' }]
  const sent: Record<string, Record<string, unknown>> = {
    'a good value': { title: 'x' },
    'a bad value': { qty: 'not a number' },
    'an unknown column': { nonsense: 1 },
    'the workflow state it has': { stage: 'Open' },
    'another workflow state': { stage: 'Closed' },
    'an amended copy': { title: 'x', amended_from: 'anything' },
  }
  const json = (method: string, body: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

  for (const id_pattern of [undefined, 'prompt'])
    test(`on a Table with ${id_pattern ? 'ids given by hand' : 'generated ids'}`, async ({ admin, createUser }) => {
      const table = 'Save Probe'
      const url = (id = '') => `/api/table/${encodeURIComponent(table)}${id && `/${id}`}`
      await admin.post('/api/table_def', { name: table, is_submittable: true, columns, ...(id_pattern ? { id_pattern } : {}) })
      const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table, row: { ...(id_pattern ? { row_id: 'ROW-1' } : {}), title: 'a', stage: 'Open' } })
      await admin.post('/api/save_row', { table: 'Workflow', row: { row_id: 'Save Probe Flow', ref_table: table, is_active: true, state_field: 'stage',
        states: [{ state: 'Open', target_status: 'draft' }, { state: 'Closed', target_status: 'draft' }],
        transitions: [{ state: 'Open', action: 'Close', next_state: 'Closed', allowed: 'System Manager' }] } })
      const viewers: Record<string, Client> = {
        'no grant': await createUserWithRole(admin, createUser, { role: 'Save Probe None', table: [] }),
        'read only': await createUserWithRole(admin, createUser, { role: 'Save Probe Reader', table, can_read: true }),
      }
      const ways: Record<string, (who: Client, id: string, row: Record<string, unknown>) => Promise<Response>> = {
        save_row: (who, id, row) => who.fetch('/api/save_row', json('POST', { table, row: { row_id: id, ...row } })),
        update: (who, id, row) => who.fetch(url(id), json('PATCH', row)),
        create: (who, id, row) => who.fetch(url(), json('POST', { row_id: id, ...row })),
      }
      for (const [viewer, who] of Object.entries(viewers))
        for (const [way, send] of Object.entries(ways))
          for (const [what, row] of Object.entries(sent)) {
            const there = await answer(await send(who, row_id, row))
            const missing = await answer(await send(who, 'NEVER-THERE', row))
            const label = `${viewer}, ${way}, ${what}`
            expect.soft(there.status, label).toBe(403)
            expect.soft([missing.status, missing.body.error.type, missing.body.error.message], label)
              .toEqual([there.status, there.body.error.type, there.body.error.message])
          }
    })
})
