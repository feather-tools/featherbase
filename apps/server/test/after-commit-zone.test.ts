// #2014: what the pipeline (src/row-write.ts, zone 3) hands the Email Rules, the webhooks and the after_commit hooks
// after a commit, and what one failing step leaves of the rest.
import { describe, expect, vi } from 'vitest'
import { sql } from '../src/db'
import { AppError } from '../src/errors'
import { clearControllers, registerController, type HookContext } from '../src/controllers'
import { test } from './pg-test'
import type { TestClient } from 'feather-testing-postgres'

const DOC = 'Acz Visit'
const CITY = 'Acz City'
const LINE = 'Acz Stop'
const act = (admin: TestClient, row: string, action: string, body?: unknown) =>
  admin.post<Record<string, unknown>>(`/api/table/${encodeURIComponent(DOC)}/${encodeURIComponent(row)}:${action}`, body)
const mails = async () => (await sql`select subject, body from email_queue where ref_table = ${DOC} order by created_at, ctid`).map((mail) => `${mail.subject} | ${mail.body}`)
const webhookRows = async () => (await sql`select payload from background_job where method = 'deliver_webhook' order by created_at, ctid`)
  .map((job) => job.payload as { event: string; row: Record<string, unknown> }).filter((sent) => sent.row.table === DOC)

/** A visit to Pune, whose mayor a Lookup shows, in the open and as a restricted column; stops as its lines; a workflow. */
async function visit(admin: TestClient): Promise<string> {
  await admin.post('/api/table_def', { name: LINE, kind: 'sub_table', columns: [{ column_name: 'place', column_type: 'Data' }] })
  await admin.post('/api/table_def', { name: CITY, id_pattern: 'prompt', columns: [{ column_name: 'mayor', column_type: 'Data' }] })
  await admin.post('/api/table_def', { name: DOC, id_pattern: 'prompt', columns: [
    { column_name: 'title', column_type: 'Data' },
    { column_name: 'city', column_type: 'Reference', reference_table: CITY },
    { column_name: 'city_mayor', column_type: 'Lookup', lookup_reference: 'city', lookup_column: 'mayor' },
    { column_name: 'kept_mayor', column_type: 'Lookup', lookup_reference: 'city', lookup_column: 'mayor', tier: 'restricted' },
    { column_name: 'stops', column_type: 'Sub-table', row_table: LINE },
  ] })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Acz Approver' } })
  await admin.post('/api/save_row', { table: 'Workflow', row: { row_id: 'Acz Flow', ref_table: DOC, is_active: true,
    states: [{ state: 'Pending', target_status: 'draft' }, { state: 'Approved', target_status: 'draft' }],
    transitions: [{ state: 'Pending', action: 'Approve', next_state: 'Approved', allowed: 'Acz Approver' }] } })
  await admin.post('/api/save_row', { table: CITY, row: { row_id: 'Pune', mayor: 'Mohan' } })
  await admin.post('/api/save_row', { table: 'Email Rule', row: { row_id: 'acz-saved', ref_table: DOC, event: 'on_save', recipient: 'a@example.test',
    subject: 'saved {{ doc.row_id }}', message: 'mayor={{ doc.city_mayor }} kept={{ doc.kept_mayor }}', enabled: true } })
  await admin.post('/api/save_row', { table: 'Webhook', row: { webhook_table: DOC, webhook_event: 'on_update', request_url: 'http://127.0.0.1:9/hook', webhook_secret: 's', enabled: true } })
  await admin.post('/api/save_row', { table: DOC, row: { row_id: 'V1', title: 'First', city: 'Pune', stops: [{ place: 'Fort' }] } })
  return 'V1'
}

describe('a Lookup or a Count in what follows a commit (#2014)', () => {
  test('after a workflow action the email and the webhook carry the Lookup, and never a restricted one', async ({ admin }) => {
    const row = await visit(admin)
    await sql`delete from email_queue where ref_table = ${DOC}`
    await act(admin, row, 'apply_workflow_action', { action: 'Approve' })
    expect(await mails()).toEqual(['saved V1 | mayor=Mohan kept='])
    const sent = (await webhookRows()).at(-1)!
    expect(sent.row).toMatchObject({ row_id: 'V1', workflow_state: 'Approved', city_mayor: 'Mohan' })
    expect(sent.row).not.toHaveProperty('kept_mayor')
  })

  test('after a plain save the email, the webhook and the after_commit hooks carry the Lookup', async ({ admin }) => {
    const row = await visit(admin)
    await sql`delete from email_queue where ref_table = ${DOC}`
    const seen: unknown[] = []
    registerController({ table: DOC, hooks: { after_commit: ({ row }: HookContext) => { seen.push(row.city_mayor) } } })
    try {
      const saved = await admin.get<Record<string, unknown>>(`/api/table/${encodeURIComponent(DOC)}/${row}`)
      await admin.post('/api/save_row', { table: DOC, row: { row_id: row, updated_at: saved.updated_at, title: 'Second' } })
    } finally { clearControllers(DOC) }
    expect(await mails()).toEqual(['saved V1 | mayor=Mohan kept='])
    const sent = (await webhookRows()).at(-1)!
    expect(sent.row).toMatchObject({ title: 'Second', city_mayor: 'Mohan' })
    expect(sent.row).not.toHaveProperty('kept_mayor')
    expect(seen).toEqual(['Mohan'])
  })
})

describe('one step failing after the commit (#2014)', () => {
  const logged = (error: { mock: { calls: unknown[][] } }) =>
    error.mock.calls.map((call) => call.map((part) => (part instanceof Error ? part.message : String(part))).join(' ')).join('\n')

  test('a broken after_commit hook is logged with its Table, row and step; the save is answered as saved and its webhook sent', async ({ admin }) => {
    const row = await visit(admin)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    registerController({ table: DOC, hooks: { after_commit: () => { throw new AppError('ValidationError', 'the app\'s rule breaks') } } })
    const before = (await webhookRows()).length
    try {
      const saved = await admin.get<Record<string, unknown>>(`/api/table/${encodeURIComponent(DOC)}/${row}`)
      await admin.post('/api/save_row', { table: DOC, row: { row_id: row, updated_at: saved.updated_at, title: 'Second' } })
      for (const part of [DOC, 'V1', 'after_commit', 'the app\'s rule breaks']) expect(logged(error)).toContain(part)
    } finally { clearControllers(DOC); error.mockRestore() }
    expect((await webhookRows()).length).toBe(before + 1)
  })

  test('a step that breaks does not stop the steps after it', async ({ admin }) => {
    await visit(admin)
    await admin.post('/api/save_row', { table: 'Webhook', row: { webhook_table: DOC, webhook_event: 'after_insert', request_url: 'http://127.0.0.1:9/hook', webhook_secret: 's', enabled: true } })
    // An assignment rule that breaks when it runs: the person it names is not there.
    await sql`insert into assignment_rule ${sql({ row_id: 'acz-rule', created_by: 'Administrator', updated_by: 'Administrator', ref_table: DOC, disabled: false })}`
    await sql`insert into assignment_rule_user ${sql({ row_id: 'acz-rule-user', created_by: 'Administrator', updated_by: 'Administrator', parent: 'acz-rule', parenttype: 'Assignment Rule', parentfield: 'users', position: 1, user: 'nobody-there' })}`
    const ran: string[] = []
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    registerController({ table: DOC, hooks: { after_commit: ({ row }: HookContext) => { ran.push(String(row.row_id)) } } })
    const before = (await webhookRows()).length
    try {
      await admin.post('/api/save_row', { table: DOC, row: { row_id: 'V9', title: 'Ninth', city: 'Pune' } })
      for (const part of [DOC, 'V9', 'assignment rules']) expect(logged(error)).toContain(part)
    } finally { clearControllers(DOC); error.mockRestore() }
    expect((await webhookRows()).length).toBe(before + 1)
    expect(ran).toEqual(['V9'])
  })
})

describe('what follows a rename (#2014)', () => {
  test('the webhook and the after_commit hooks are given the row\'s lines under its new id', async ({ admin }) => {
    const row = await visit(admin)
    const parents: unknown[] = []
    const lines = (given: Record<string, unknown>) => (given.stops as { parent: string; place: string }[]).map((line) => `${line.place} of ${line.parent}`)
    registerController({ table: DOC, hooks: { after_commit: ({ row }: HookContext) => { parents.push(...lines(row)) } } })
    try {
      await act(admin, row, 'rename', { new_name: 'V2' })
    } finally { clearControllers(DOC) }
    expect(parents).toEqual(['Fort of V2'])
    expect(lines((await webhookRows()).at(-1)!.row)).toEqual(['Fort of V2'])
  })
})
