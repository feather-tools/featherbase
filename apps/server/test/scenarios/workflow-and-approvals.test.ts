// #1984: a workflow action is a save like any other, so the Table's own checks run on it.
import { describe, expect, vi } from 'vitest'
import { actionTransaction } from '../../src/action-transaction'
import { sql } from '../../src/db'
import { clearControllers, registerController, type HookContext } from '../../src/controllers'
import { applyWorkflowAction } from '../../src/workflow'
import { expectApiError } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import type { TestClient } from 'feather-testing-postgres'

const scenario = scenarioFor(test, 'workflow-and-approvals')
const CLAIM = 'Wfp Expense Claim'
const APPROVER = 'Wfp Approver'
const approve = (admin: TestClient, row: string) =>
  admin.post(`/api/table/${encodeURIComponent(CLAIM)}/${row}:apply_workflow_action`, { action: 'Approve' })
const stateOf = async (row: string) => (await sql`select workflow_state from featherbase.wfp_expense_claim where row_id = ${row}`)[0]?.workflow_state

/** An expense claim waiting for approval, under a workflow whose Approve action moves it to Approved. */
async function pendingClaim(admin: TestClient, amount: number | null): Promise<string> {
  await admin.post('/api/table_def', { name: CLAIM, columns: [{ column_name: 'title', column_type: 'Data' }, { column_name: 'amount', column_type: 'Int' }] })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: APPROVER } })
  await admin.post('/api/save_row', {
    table: 'Workflow',
    row: {
      row_id: 'Wfp Flow', ref_table: CLAIM, is_active: true,
      states: [{ state: 'Pending', target_status: 'draft' }, { state: 'Approved', target_status: 'draft' }],
      transitions: [{ state: 'Pending', action: 'Approve', next_state: 'Approved', allowed: APPROVER }],
    },
  })
  return (await admin.post<{ row_id: string }>('/api/save_row', { table: CLAIM, row: { title: 'Taxi', amount } })).row_id
}

const refusesNoAmount = (admin: TestClient) => admin.post('/api/save_row', {
  table: 'Server Script',
  row: { row_id: 'wfp-amount', script_type: 'Document Event', ref_table: CLAIM, event: 'validate', enabled: true,
    script: 'if (doc.workflow_state === "Approved" && !doc.amount) featherbase.throw("A claim needs an amount before it is approved")' },
})

describe('a workflow action runs the Table\'s checks (#1984)', () => {
  scenario('A script refuses the approval', async ({ admin }, step) => {
    let claim = '', asked!: Promise<unknown>
    await step('an expense claim with no amount, waiting for approval', async () => { claim = await pendingClaim(admin, null) })
    await step('a script on expense claims that refuses an approved claim with no amount', () => refusesNoAmount(admin))
    await step('an approver approves the claim', () => { asked = approve(admin, claim); asked.catch(() => {}) })
    await step('the approval is refused with the script\'s message', () =>
      expectApiError(asked, { status: 417, message: expect.stringContaining('A claim needs an amount before it is approved') }))
    await step('the claim is still waiting for approval', async () => {
      expect(await stateOf(claim)).toBe('Pending')
      expect(await sql`select 1 from workflow_action where ref_table = ${CLAIM} and ref_name = ${claim}`).toHaveLength(0)
    })
  })

  scenario('A claim with an amount is approved', async ({ admin }, step) => {
    let claim = ''
    await step('an expense claim for 200, waiting for approval', async () => { claim = await pendingClaim(admin, 200) })
    await step('a script on expense claims that refuses an approved claim with no amount', () => refusesNoAmount(admin))
    await step('an approver approves the claim', () => approve(admin, claim))
    await step('the claim is approved', async () => { expect(await stateOf(claim)).toBe('Approved') })
  })

  test('an app\'s hooks run on the action, in the order of a save, seeing the row before and after', async ({ admin }) => {
    const claim = await pendingClaim(admin, 200)
    const seen: string[] = []
    const note = (event: string) => ({ row, old }: HookContext) => { seen.push(`${event}: ${String(old?.workflow_state)} -> ${String(row.workflow_state)}`) }
    registerController({ table: CLAIM, hooks: {
      before_validate: note('before_validate'), validate: note('validate'), before_save: note('before_save'),
      after_save: note('after_save'), on_update: note('on_update'), after_commit: note('after_commit'),
    } })
    try {
      await approve(admin, claim)
    } finally { clearControllers(CLAIM) }
    expect(seen).toEqual(['before_validate', 'validate', 'before_save', 'after_save', 'on_update', 'after_commit'].map((event) => `${event}: Pending -> Approved`))
  })

  test('a hook cannot change another column through the action, and the action names who took it', async ({ admin }) => {
    const claim = await pendingClaim(admin, 200)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    registerController({ table: CLAIM, hooks: { before_save: ({ row }) => { row.title = 'Rewritten' } } })
    try {
      await approve(admin, claim)
      // The app's author is told, in the log, that the change was not stored.
      expect(warn.mock.calls.flat().join(' ')).toMatch(new RegExp(`${CLAIM}.*title.*not stored`))
    } finally { clearControllers(CLAIM); warn.mockRestore() }
    const [stored] = await sql`select title, workflow_state, updated_by from featherbase.wfp_expense_claim where row_id = ${claim}`
    expect(stored).toMatchObject({ title: 'Taxi', workflow_state: 'Approved', updated_by: admin.user })
  })

  test('a webhook for an update is sent after the action', async ({ admin }) => {
    const claim = await pendingClaim(admin, 200)
    await admin.post('/api/save_row', { table: 'Webhook', row: { webhook_table: CLAIM, webhook_event: 'on_update', request_url: 'http://127.0.0.1:9/hook', webhook_secret: 's', enabled: true } })
    const queued = async () => (await sql`select 1 from background_job where method = 'deliver_webhook'`).length
    const before = await queued()
    await approve(admin, claim)
    expect(await queued()).toBe(before + 1)
  })
})

// #2014: the pipeline owns what follows a commit, so it waits for the commit that counts.
describe('what follows a change waits for the whole action (#2014)', () => {
  const sent = scenarioFor(test, 'notifications-email-and-webhooks')
  const calls = async () => (await sql`select 1 from background_job where method = 'deliver_webhook'`).length
  const calledOnChange = (admin: TestClient) =>
    admin.post('/api/save_row', { table: 'Webhook', row: { webhook_table: CLAIM, webhook_event: 'on_update', request_url: 'http://127.0.0.1:9/hook', webhook_secret: 's', enabled: true } })

  sent('An approval inside a larger action that fails', async ({ admin }, step) => {
    let claim = '', before = 0
    const committed: string[] = []
    await step('an expense claim waiting for approval', async () => { claim = await pendingClaim(admin, 200) })
    await step('another system is called whenever an expense claim changes', async () => { await calledOnChange(admin); before = await calls() })
    registerController({ table: CLAIM, hooks: { after_commit: ({ row }) => { committed.push(String(row.workflow_state)) } } })
    try {
      await step('the claim is approved as one step of a larger action whose next step fails', async () => {
        await expect(actionTransaction(async () => {
          await applyWorkflowAction(CLAIM, claim, 'Approve', admin.user!)
          // Nothing has followed the approval while the larger action is still open.
          expect(committed).toEqual([])
          throw new Error('the next step fails')
        })).rejects.toThrow('the next step fails')
      })
    } finally { clearControllers(CLAIM) }
    await step('the claim is still waiting for approval', async () => { expect(await stateOf(claim)).toBe('Pending') })
    await step('the other system is not called', async () => {
      expect(await calls()).toBe(before)
      expect(committed).toEqual([])
    })
  })

  sent('An approval inside a larger action that is saved', async ({ admin }, step) => {
    let claim = '', before = 0
    const committed: string[] = []
    await step('an expense claim waiting for approval', async () => { claim = await pendingClaim(admin, 200) })
    await step('another system is called whenever an expense claim changes', async () => { await calledOnChange(admin); before = await calls() })
    registerController({ table: CLAIM, hooks: { after_commit: ({ row }) => { committed.push(String(row.workflow_state)) } } })
    try {
      await step('the claim is approved as one step of a larger action that is saved', async () => {
        await actionTransaction(async () => {
          await applyWorkflowAction(CLAIM, claim, 'Approve', admin.user!)
          expect(committed).toEqual([])
        })
      })
    } finally { clearControllers(CLAIM) }
    await step('the claim is approved', async () => { expect(await stateOf(claim)).toBe('Approved') })
    await step('the other system is called once', async () => {
      expect(await calls()).toBe(before + 1)
      expect(committed).toEqual(['Approved'])
    })
  })
})
