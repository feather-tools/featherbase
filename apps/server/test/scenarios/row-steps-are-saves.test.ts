// #2014: submitting, cancelling and renaming a row are saves like any other, so the Table's own checks run on them.
import { describe, expect } from 'vitest'
import { sql } from '../../src/db'
import { AppError } from '../../src/errors'
import { clearControllers, registerController, type HookContext } from '../../src/controllers'
import { expectApiError } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import type { TestClient } from 'feather-testing-postgres'

const scenario = scenarioFor(test, 'tables-and-fields')
const EXPENSE = 'Rss Expense'
const act = (admin: TestClient, table: string, row: string, action: string, body?: unknown) =>
  admin.post<Record<string, unknown>>(`/api/table/${encodeURIComponent(table)}/${encodeURIComponent(row)}:${action}`, body)
const stageOf = async (row: string) => (await sql`select submission_status from featherbase.rss_expense where row_id = ${row}`)[0]?.submission_status
const script = (admin: TestClient, id: string, table: string, event: string, body: string) =>
  admin.post('/api/save_row', { table: 'Server Script', row: { row_id: id, script_type: 'Document Event', ref_table: table, event, enabled: true, script: body } })

async function draftExpense(admin: TestClient, amount: number | null): Promise<string> {
  await admin.post('/api/table_def', { name: EXPENSE, is_submittable: true, columns: [{ column_name: 'title', column_type: 'Data' }, { column_name: 'amount', column_type: 'Int' }] })
  return (await admin.post<{ row_id: string }>('/api/save_row', { table: EXPENSE, row: { title: 'Taxi', amount } })).row_id
}
const refusesNoAmount = (admin: TestClient) => script(admin, 'rss-amount', EXPENSE, 'validate',
  'if (doc.submission_status === "submitted" && !doc.amount) featherbase.throw("An expense needs an amount before it is submitted")')

describe('submitting and cancelling run the Table\'s checks (#2014)', () => {
  scenario('A script refuses the submission', async ({ admin }, step) => {
    let expense = '', asked!: Promise<unknown>
    await step('a draft expense with no amount', async () => { expense = await draftExpense(admin, null) })
    await step('a script on expenses that refuses a submitted expense with no amount', () => refusesNoAmount(admin))
    await step('the expense is submitted', () => { asked = act(admin, EXPENSE, expense, 'submit'); asked.catch(() => {}) })
    await step('the submission is refused with the script\'s message', () =>
      expectApiError(asked, { status: 417, message: expect.stringContaining('An expense needs an amount before it is submitted') }))
    await step('the expense is still a draft', async () => { expect(await stageOf(expense)).toBe('draft') })
  })

  scenario('An expense with an amount is submitted', async ({ admin }, step) => {
    let expense = ''
    await step('a draft expense for 200', async () => { expense = await draftExpense(admin, 200) })
    await step('a script on expenses that refuses a submitted expense with no amount', () => refusesNoAmount(admin))
    await step('the expense is submitted', () => act(admin, EXPENSE, expense, 'submit'))
    await step('the expense is submitted', async () => { expect(await stageOf(expense)).toBe('submitted') })
  })

  scenario('A script refuses the cancellation', async ({ admin }, step) => {
    let expense = '', asked!: Promise<unknown>
    await step('a submitted expense for 200', async () => { expense = await draftExpense(admin, 200); await act(admin, EXPENSE, expense, 'submit') })
    await step('a script on expenses that refuses a cancelled expense', () => script(admin, 'rss-cancel', EXPENSE, 'before_save',
      'if (doc.submission_status === "cancelled") featherbase.throw("An expense is never cancelled")'))
    await step('the expense is cancelled', () => { asked = act(admin, EXPENSE, expense, 'cancel'); asked.catch(() => {}) })
    await step('the cancellation is refused with the script\'s message', () =>
      expectApiError(asked, { status: 417, message: expect.stringContaining('An expense is never cancelled') }))
    await step('the expense is still submitted', async () => { expect(await stageOf(expense)).toBe('submitted') })
  })

  test('an app\'s hooks run on a submission, in the order of a save with the step\'s own hooks, seeing the row before and after', async ({ admin }) => {
    const expense = await draftExpense(admin, 200)
    const seen: string[] = []
    const note = (event: string) => ({ row, old }: HookContext) => { seen.push(`${event}: ${String(old?.submission_status)} -> ${String(row.submission_status)}`) }
    const events = ['before_validate', 'validate', 'before_save', 'before_submit', 'after_save', 'on_update', 'on_submit', 'after_commit'] as const
    registerController({ table: EXPENSE, hooks: Object.fromEntries(events.map((event) => [event, note(event)])) })
    try {
      await act(admin, EXPENSE, expense, 'submit')
    } finally { clearControllers(EXPENSE) }
    expect(seen).toEqual(events.map((event) => `${event}: draft -> submitted`))
  })

  test('a hook that refuses a cancellation leaves the row submitted', async ({ admin }) => {
    const expense = await draftExpense(admin, 200)
    await act(admin, EXPENSE, expense, 'submit')
    registerController({ table: EXPENSE, hooks: { validate: ({ row }) => { if (row.submission_status === 'cancelled') throw new AppError('ValidationError', 'The app keeps this expense') } } })
    try {
      await expect(act(admin, EXPENSE, expense, 'cancel')).rejects.toMatchObject({ message: expect.stringContaining('The app keeps this expense') })
    } finally { clearControllers(EXPENSE) }
    expect(await stageOf(expense)).toBe('submitted')
  })
})
