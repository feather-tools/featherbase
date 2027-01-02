// #2014: the pipeline (src/row-write.ts) runs what follows a commit, so it waits for the commit that counts.
import { describe, expect } from 'vitest'
import { actionTransaction } from '../../src/action-transaction'
import { sql } from '../../src/db'
import { clearControllers, registerController } from '../../src/controllers'
import { applyWorkflowAction } from '../../src/workflow'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import type { TestClient } from 'feather-testing-postgres'

const scenario = scenarioFor(test, 'notifications-email-and-webhooks')
const CLAIM = 'New Expense Claim'
const APPROVER = 'New Approver'
const stateOf = async (row: string) => (await sql`select workflow_state from featherbase.new_expense_claim where row_id = ${row}`)[0]?.workflow_state

/** An expense claim waiting for approval, under a workflow whose Approve action moves it to Approved. */
async function pendingClaim(admin: TestClient): Promise<string> {
  await admin.post('/api/table_def', { name: CLAIM, columns: [{ column_name: 'title', column_type: 'Data' }] })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: APPROVER } })
  await admin.post('/api/save_row', {
    table: 'Workflow',
    row: {
      row_id: 'New Flow', ref_table: CLAIM, is_active: true,
      states: [{ state: 'Pending', target_status: 'draft' }, { state: 'Approved', target_status: 'draft' }],
      transitions: [{ state: 'Pending', action: 'Approve', next_state: 'Approved', allowed: APPROVER }],
    },
  })
  return (await admin.post<{ row_id: string }>('/api/save_row', { table: CLAIM, row: { title: 'Taxi' } })).row_id
}

describe('what follows a change waits for the whole action (#2014)', () => {
  const calls = async () => (await sql`select 1 from background_job where method = 'deliver_webhook'`).length
  const calledOnChange = (admin: TestClient) =>
    admin.post('/api/save_row', { table: 'Webhook', row: { webhook_table: CLAIM, webhook_event: 'on_update', request_url: 'http://127.0.0.1:9/hook', webhook_secret: 's', enabled: true } })

  scenario('An approval inside a larger action that fails', async ({ admin }, step) => {
    let claim = '', before = 0
    const committed: string[] = []
    await step('an expense claim waiting for approval', async () => { claim = await pendingClaim(admin) })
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

  scenario('An approval inside a larger action that is saved', async ({ admin }, step) => {
    let claim = '', before = 0
    const committed: string[] = []
    await step('an expense claim waiting for approval', async () => { claim = await pendingClaim(admin) })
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
