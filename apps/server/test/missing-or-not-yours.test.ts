// #1740: what someone who may not reach a record is told, when it is there and when it is not. Saving already gives the
// two the same answer (#1702). Each way below that still tells them apart is a known defect until the owner has chosen
// the answer: `test.fails` holds it, and whoever fixes it moves it to SAME.
import { describe, expect } from 'vitest'
import { grantRole } from './fixtures'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'

const TABLE = 'Night Job'
const THERE = 'JOB-1'
const MISSING = 'JOB-9'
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
const SAME = ['changing it', 'starring it']

async function jobs(admin: TestClient) {
  await admin.post('/api/table_def', { name: TABLE, id_pattern: 'prompt', is_submittable: true, columns: [
    { column_name: 'title', column_type: 'Data' }, { column_name: 'stage', column_type: 'Choice', choices: 'Open\nApproved' }] })
  await admin.post('/api/save_row', { table: TABLE, row: { row_id: THERE, title: 'Paint the hall', stage: 'Open' } })
  await admin.post('/api/save_row', { table: 'Workflow', row: { row_id: 'Night Job Steps', ref_table: TABLE, is_active: true, state_field: 'stage',
    states: [{ state: 'Open' }, { state: 'Approved' }], transitions: [{ state: 'Open', action: 'Approve', next_state: 'Approved', allowed: 'System Manager' }] } })
}

/** The whole answer, with the id the person sent taken out: what is left must not say which of the two it was. */
async function told(client: TestClient, ask: Ask, id: string) {
  const response = await ask(client, id)
  return { status: response.status, body: (await response.text()).replaceAll(id, '<id>') }
}

describe('someone with no rights on a record is told the same whether or not it is there', () => {
  for (const [way, ask] of Object.entries(WAYS)) {
    const held = SAME.includes(way) ? test : test.fails
    held(SAME.includes(way) ? way : `${way} (#1740)`, async ({ admin, createUser }) => {
      await jobs(admin)
      // May comment and upload in general, so what answers is the record and not the comment or the file.
      await grantRole(admin, { role: 'Remarker', table: ['Comment', 'File'], can_read: true, can_create: true })
      const stranger = await createUser({ roles: ['Remarker'] })
      expect(await told(stranger, ask, MISSING)).toEqual(await told(stranger, ask, THERE))
    })
  }
})

test.fails('a save outside a person\'s Data Scope does not say what it is outside of (#1740)', async ({ admin, createUser }) => {
  await jobs(admin)
  const store = 'Night Store'
  await admin.post('/api/table_def', { name: store, id_pattern: 'prompt', columns: [{ column_name: 'city', column_type: 'Data' }] })
  for (const row_id of ['STORE-A', 'STORE-B']) await admin.post('/api/save_row', { table: store, row: { row_id } })
  const sale = 'Night Sale'
  await admin.post('/api/table_def', { name: sale, id_pattern: 'prompt', columns: [
    { column_name: 'store', column_type: 'Reference', reference_table: store }, { column_name: 'note', column_type: 'Data' }] })
  await admin.post('/api/save_row', { table: sale, row: { row_id: 'SALE-1', store: 'STORE-B' } })
  await grantRole(admin, { role: 'Night Seller', table: [sale, store], can_read: true, can_write: true })
  const asha = await createUser({ roles: ['Night Seller'] })
  await admin.post('/api/save_row', { table: 'Data Scope', row: { person: asha.user, allow_table: store, for_value: 'STORE-A' } })
  const change: Ask = (client, id) => client.fetch(`/api/table/${encodeURIComponent(sale)}/${id}`,
    { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 'x', updated_at: NOW }) })
  expect(await told(asha, change, 'SALE-9')).toEqual(await told(asha, change, 'SALE-1'))
})
