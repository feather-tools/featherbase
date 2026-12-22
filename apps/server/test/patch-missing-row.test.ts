// #1702: PATCH changes a row that is there. A row that was deleted, or never
// made, is refused as not found and nothing is created, and someone who may
// not reach a row gets the same answer as for one that is not there.
import { describe, expect } from 'vitest'
import { test } from './pg-test'
import { createUserWithRole } from './fixtures'

const TABLE = 'Patch Job'

async function jobTable(admin: { post: <T>(path: string, body: unknown) => Promise<T> }) {
  await admin.post('/api/table_def', { name: TABLE, id_pattern: 'prompt', columns: [
    { column_name: 'title', column_type: 'Data', in_list_view: true },
    { column_name: 'stage', column_type: 'Data' },
  ] })
  return admin.post<{ updated_at: string }>('/api/save_row', { table: TABLE, row: { row_id: 'JOB-1', title: 'Paint the hall', stage: 'Open' } })
}
const answer = async (response: Response) => ({ status: response.status, body: await response.json() })
const patch = (client: { fetch: (path: string, init?: RequestInit) => Promise<Response> }, rowId: string, body: unknown) =>
  client.fetch(`/api/table/${encodeURIComponent(TABLE)}/${encodeURIComponent(rowId)}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('PATCH to a row that is not there', () => {
  test('a PATCH to a deleted row is refused as not found and makes nothing', async ({ admin }) => {
    const job = await jobTable(admin)
    const deleted = await admin.fetch(`/api/table/${encodeURIComponent(TABLE)}/JOB-1?updated_at=${encodeURIComponent(job.updated_at)}`, { method: 'DELETE' })
    expect(deleted.status).toBe(200)
    const refused = await answer(await patch(admin, 'JOB-1', { stage: 'Done', updated_at: job.updated_at }))
    expect(refused).toMatchObject({ status: 404, body: { type: 'NotFoundError' } })
    expect((await admin.fetch(`/api/table/${encodeURIComponent(TABLE)}/JOB-1`)).status).toBe(404)
  })

  test('a PATCH to a row that never existed is refused as not found and makes nothing', async ({ admin }) => {
    await jobTable(admin)
    const refused = await answer(await patch(admin, 'JOB-NEVER', { stage: 'Done', updated_at: new Date().toISOString() }))
    expect(refused).toMatchObject({ status: 404, body: { type: 'NotFoundError' } })
    expect((await admin.fetch(`/api/table/${encodeURIComponent(TABLE)}/JOB-NEVER`)).status).toBe(404)
  })

  test('a PATCH still changes a row that is there', async ({ admin }) => {
    const job = await jobTable(admin)
    const changed = await answer(await patch(admin, 'JOB-1', { stage: 'Done', updated_at: job.updated_at }))
    expect(changed).toMatchObject({ status: 200, body: { row_id: 'JOB-1', title: 'Paint the hall', stage: 'Done' } })
  })

  test('someone who may change only their own rows gets the same answer for a row not theirs as for one not there', async ({ admin, createUser }) => {
    const job = await jobTable(admin)
    const writer = await createUserWithRole(admin, createUser, { role: 'Patch Writer', table: TABLE, can_read: true, can_write: true, can_create: true, own_rows_only: true })
    const notTheirs = await answer(await patch(writer, 'JOB-1', { stage: 'Done', updated_at: job.updated_at }))
    const notThere = await answer(await patch(writer, 'JOB-GONE', { stage: 'Done', updated_at: job.updated_at }))
    const strip = (a: { status: number; body: Record<string, unknown> }) => ({ status: a.status, type: a.body.type,
      message: String(a.body.message ?? a.body.error ?? '').replaceAll('JOB-1', '<row>').replaceAll('JOB-GONE', '<row>') })
    expect(strip(notThere)).toEqual(strip(notTheirs))
    expect(notThere.status).toBe(404)
    expect((await admin.fetch(`/api/table/${encodeURIComponent(TABLE)}/JOB-GONE`)).status).toBe(404)
  })

  test('someone who may not change the Table gets the same answer for a row there as for one not there', async ({ admin, createUser }) => {
    const job = await jobTable(admin)
    const reader = await createUserWithRole(admin, createUser, { role: 'Patch Reader', table: TABLE, can_read: true })
    const there = await answer(await patch(reader, 'JOB-1', { stage: 'Done', updated_at: job.updated_at }))
    const notThere = await answer(await patch(reader, 'JOB-GONE', { stage: 'Done', updated_at: job.updated_at }))
    expect({ status: notThere.status, type: notThere.body.type }).toEqual({ status: there.status, type: there.body.type })
    expect((await admin.fetch(`/api/table/${encodeURIComponent(TABLE)}/JOB-GONE`)).status).toBe(404)
  })
})
