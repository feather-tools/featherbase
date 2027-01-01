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
      const refused = act(admin, EXPENSE, expense, 'cancel')
      await expect(refused).rejects.toMatchObject({ message: expect.stringContaining('The app keeps this expense') })
      // A submitted row is changed only by cancelling it, so the person is told what the refusal leaves them with.
      await expect(refused).rejects.toMatchObject({ message: expect.stringContaining('stays submitted until the check that refused this allows it') })
    } finally { clearControllers(EXPENSE) }
    expect(await stageOf(expense)).toBe('submitted')
  })
})

const CUSTOMER = 'Rss Customer'
const ORDER = 'Rss Order'
const LINE = 'Rss Contact'
const customerOf = async (order: string) => (await sql`select customer from featherbase.rss_order where row_id = ${order}`)[0]?.customer
const customers = async () => (await sql`select row_id from featherbase.rss_customer order by row_id`).map((row) => row.row_id)

/** The customer "Acme", with one contact line, and an order that links to it. Answers the order's id. */
async function acmeWithAnOrder(admin: TestClient): Promise<string> {
  await admin.post('/api/table_def', { name: LINE, kind: 'sub_table', columns: [{ column_name: 'person', column_type: 'Data' }] })
  await admin.post('/api/table_def', { name: CUSTOMER, id_pattern: 'prompt', columns: [{ column_name: 'city', column_type: 'Data' }, { column_name: 'contacts', column_type: 'Sub-table', row_table: LINE }] })
  await admin.post('/api/table_def', { name: ORDER, columns: [{ column_name: 'customer', column_type: 'Reference', reference_table: CUSTOMER }] })
  await admin.post('/api/save_row', { table: CUSTOMER, row: { row_id: 'Acme', city: 'Pune', contacts: [{ person: 'Asha' }] } })
  return (await admin.post<{ row_id: string }>('/api/save_row', { table: ORDER, row: { customer: 'Acme' } })).row_id
}
const refusesLongIds = (admin: TestClient) => script(admin, 'rss-id', CUSTOMER, 'validate',
  'if (String(doc.row_id).length > 10) featherbase.throw("A customer\'s id is at most ten letters")')
const rename = (admin: TestClient, to: string) => act(admin, CUSTOMER, 'Acme', 'rename', { new_name: to })

describe('a rename runs the Table\'s checks (#2014)', () => {
  scenario('A script refuses the new id', async ({ admin }, step) => {
    let order = '', asked!: Promise<unknown>
    await step('the customer "Acme" with an order that links to it', async () => { order = await acmeWithAnOrder(admin) })
    await step('a script on customers that refuses an id longer than ten letters', () => refusesLongIds(admin))
    await step('the customer "Acme" is renamed "Acme Corporation"', () => { asked = rename(admin, 'Acme Corporation'); asked.catch(() => {}) })
    await step('the rename is refused with the script\'s message', () =>
      expectApiError(asked, { status: 417, message: expect.stringContaining('A customer\'s id is at most ten letters') }))
    await step('the customer is still "Acme"', async () => { expect(await customers()).toEqual(['Acme']) })
    await step('the order still links to "Acme"', async () => { expect(await customerOf(order)).toBe('Acme') })
  })

  scenario('A new id the script allows', async ({ admin }, step) => {
    let order = ''
    await step('the customer "Acme" with an order that links to it', async () => { order = await acmeWithAnOrder(admin) })
    await step('a script on customers that refuses an id longer than ten letters', () => refusesLongIds(admin))
    await step('the customer "Acme" is renamed "Acme Corp"', () => rename(admin, 'Acme Corp'))
    await step('the customer is "Acme Corp"', async () => { expect(await customers()).toEqual(['Acme Corp']) })
    await step('the order links to "Acme Corp"', async () => { expect(await customerOf(order)).toBe('Acme Corp') })
  })

  test('an app\'s hooks run on a rename, in the order of a save, seeing the row with its lines under its old and new id', async ({ admin }) => {
    await acmeWithAnOrder(admin)
    const seen: string[] = []
    const note = (event: string) => ({ row, old }: HookContext) => {
      seen.push(`${event}: ${String(old?.row_id)} -> ${String(row.row_id)}, ${(row.contacts as { person: string }[] | undefined)?.map((line) => line.person).join()}`)
    }
    const events = ['before_validate', 'validate', 'before_save', 'after_save', 'on_update', 'after_commit'] as const
    registerController({ table: CUSTOMER, hooks: Object.fromEntries(events.map((event) => [event, note(event)])) })
    try {
      await rename(admin, 'Acme Corp')
    } finally { clearControllers(CUSTOMER) }
    expect(seen).toEqual(events.map((event) => `${event}: Acme -> Acme Corp, Asha`))
  })

  test('a hook that refuses after the row is stored leaves the row, its lines and its links as they were', async ({ admin }) => {
    const order = await acmeWithAnOrder(admin)
    // The last hook in the transaction: by now the row is stored under its new id and its lines and links have followed.
    registerController({ table: CUSTOMER, hooks: { on_update: async ({ row, tx }) => {
      expect((await tx`select parent from featherbase.rss_contact`).map((line) => line.parent)).toEqual([row.row_id])
      throw new AppError('ValidationError', 'The app keeps this name')
    } } })
    try {
      await expect(rename(admin, 'Acme Corp')).rejects.toMatchObject({ message: expect.stringContaining('The app keeps this name') })
    } finally { clearControllers(CUSTOMER) }
    expect(await customers()).toEqual(['Acme'])
    expect(await customerOf(order)).toBe('Acme')
    expect((await sql`select parent from featherbase.rss_contact`).map((line) => line.parent)).toEqual(['Acme'])
  })
})
