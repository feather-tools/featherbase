import { isWorkedOutColumn } from 'shared'
import { afterDocumentCommit, awaitsCommit } from './action-transaction'
import { evaluateAssignmentRules } from './assignment-rules'
import { hasHooks, runHooks, type HookContext } from './controllers'
import { sql } from './db'
import { evaluateEmailRules } from './email-rules'
import type { TableMeta } from './meta'
import { runDocEventScripts } from './server-scripts'
import { isBound } from './sources/dispatch'
import { tableRelation } from './table-engine'
import { evaluateWebhooks } from './webhooks'
import { notifyApproversOfNewRow } from './workflow'
import { workedOutValues } from './worked-out-columns'

// The row write pipeline (#1984; CLAUDE.md § Architecture invariants, 2): the one place that says in what order a
// save's steps run, and the one place that stores the row. A path that changes a Table's row calls saveRow inside its
// transaction; test/row-writes-guard.test.ts counts the statements that still go round it.
//
// The order, in three zones:
//
//   1. Before the save, in the transaction. The row is still only in memory, and a hook may change it or refuse it.
//        a new row:  before_insert -> before_validate -> validate -> before_save
//        a change:                    before_validate -> validate -> before_save
//      Then the caller's own checks run on the row the hooks leave behind, and the row is stored.
//   2. After the save, in the same transaction. The row is stored; a hook may write other rows, or refuse and undo it all.
//        a new row:  after_insert -> after_save -> on_update
//        a change:                   after_save -> on_update
//   3. After the commit, which can no longer be undone (#2014). saveRow registers this zone itself, so no caller can
//      forget it, and it waits for the commit that counts: a save made inside another action's transaction is followed
//      only when the outer one commits, and by nothing when it does not.
//        a new row:  Email Rules (on_create, on_save) -> approvers told -> assignment rules -> webhooks (after_insert) -> after_commit
//        a change:   Email Rules (on_save) -> webhooks (on_update) -> after_commit
//      Submit and cancel (`step`) add their own hooks: before_submit / before_cancel last in zone 1, on_submit /
//      on_cancel after on_update in zone 2. What follows their commit is their own: the Email Rules and webhooks of
//      on_submit / on_cancel, then after_commit.
//      A connected Table's save is followed by the Email Rules and the webhooks only, as before this zone moved here.
//      Each is given the row with its Lookup and Count columns, worked out as the person who saved (#2001); what
//      leaves the server is stripped of restricted columns by the step that sends it. They are worked out only when a
//      step has someone to give the row to (an enabled rule or webhook, an after_commit hook), and once for all.
//      A failure here is logged, not raised: the save has happened. Each step is caught on its own, the log names
//      the Table, the row and the step, and the steps after it still run. There is no outbox yet, so what a crash
//      interrupts is not sent later.
//
// A Table's Server Scripts run after the hooks of validate, before_save and after_save. A thrown error in zones 1 and 2
// ends the caller's transaction, so nothing of the save is kept.

type Row = Record<string, unknown>

/** What a save stores, decided once the before hooks have run: a new row, a change to the row `id` names, or a row kept
 *  elsewhere (a connected Table's source stores it, through its driver). */
export type RowStore =
  | { insert: Row; into: string }
  | { update: Row; in: string; key: string; id: string }
  | { elsewhere: () => Promise<Row> }

export interface SaveSteps {
  /** Whether the Table's Server Scripts run. A connected Table's save runs none (EDS-6). */
  scripts: boolean
  /** Between before_validate and validate: what settles the row before the checks see it (needs-column). */
  settle?: () => void | Promise<void>
  /** After the before hooks, on the row they leave behind: the caller's checks, answering what to store. */
  store: () => Promise<RowStore>
  /** After the row is stored and before the after hooks: what is saved with it (lines, history, files). It may answer
   *  the row the after hooks see; otherwise they see the row as stored. */
  stored?: (row: Row) => Promise<Row | void>
  /** After the commit: the row as what follows it sees it, and as the caller answers it (with its lines). Without it,
   *  they see the row the after hooks saw. */
  committed?: (row: Row) => Promise<Row>
  /** The save is a step with hooks and notices of its own: submitting or cancelling the row. */
  step?: 'submit' | 'cancel'
  /** Why nothing follows this save's commit. Only for a step whose caller reports the row another way. */
  quiet?: string
}

/** Save a row through the whole trigger chain, in the transaction `ctx.tx` holds. Answers the row as stored. */
export async function saveRow(ctx: HookContext, steps: SaveSteps): Promise<Row> {
  const table = ctx.meta.name
  if (ctx.isNew) await runHooks('before_insert', ctx)
  await runHooks('before_validate', ctx)
  await steps.settle?.()
  await runHooks('validate', ctx)
  if (steps.scripts) await runDocEventScripts('validate', table, ctx.row, ctx.tx)
  await runHooks('before_save', ctx)
  if (steps.scripts) await runDocEventScripts('before_save', table, ctx.row, ctx.tx)
  if (steps.step) await runHooks(`before_${steps.step}`, ctx)
  const row = await storeRow(ctx.tx, await steps.store())
  ctx.row = (await steps.stored?.(row)) ?? { ...row }
  if (ctx.isNew) await runHooks('after_insert', ctx)
  await runHooks('after_save', ctx)
  await runHooks('on_update', ctx)
  if (steps.step) await runHooks(`on_${steps.step}`, ctx)
  if (steps.scripts) await runDocEventScripts('after_save', table, ctx.row, ctx.tx)
  if (!steps.quiet) await followCommit(ctx, steps, row)
  return row
}

/** Zone 3: register what follows the commit of the transaction this save is in. */
async function followCommit(ctx: HookContext, steps: SaveSteps, stored: Row): Promise<void> {
  // Outside afterCommitOf the zone would run at once, inside a transaction that may still be undone.
  if (!awaitsCommit()) throw new Error(`saveRow(${ctx.meta.name}) runs inside afterCommitOf or an action transaction, so what follows its commit can wait for it`)
  const { meta, user, isNew, old } = ctx
  const table = meta.name
  const seen = ctx.row
  const connected = isBound(meta)
  const worked = connected ? [] : meta.columns.filter(isWorkedOutColumn)
  await afterDocumentCommit(async () => {
    let row: Row = { table, ...seen }
    // Each step on its own: one that breaks is logged with what it was for, and the steps after it still run.
    const failed = (name: string, error: unknown) =>
      console.error(`[row-write] ${table} ${String(row.row_id ?? stored[meta.row_key] ?? '')}: after the commit, ${name} failed. The row is saved, and the steps after this one still run.`, error)
    const step = async (name: string, run: () => Promise<unknown>) => {
      try { await run() } catch (error) { failed(name, error) }
    }
    if (steps.committed) await step('reading the row as saved', async () => { row = await steps.committed!(stored) })
    // The row with its Lookups and Counts. They cost queries, so they are worked out only when a step has someone to
    // give the row to (a rule, a webhook, a hook), and once for all of them. The row is put together for each step:
    // an assignment rule writes its assignee into `row`.
    let workedOut: Promise<Row> | undefined
    const given = async (): Promise<Row> => {
      if (!worked.length) return row
      workedOut ??= workedOutValues(meta, worked, row, user).catch((error) => { failed('working out its Lookup and Count columns', error); return {} })
      return { ...row, ...(await workedOut) }
    }
    if (steps.step) {
      const event = `on_${steps.step}` as const
      await step(`the Email Rules (${event})`, () => evaluateEmailRules(event, table, given))
      await step(`the webhooks (${event})`, () => evaluateWebhooks(event, table, given))
    } else {
      if (isNew) await step('the Email Rules (on_create)', () => evaluateEmailRules('on_create', table, given))
      await step('the Email Rules (on_save)', () => evaluateEmailRules('on_save', table, given, old))
      if (isNew && !connected) {
        // Neither reads a Lookup or a Count: they are given the stored row, as before.
        await step('telling the approvers', () => notifyApproversOfNewRow(table, row, user))
        await step('the assignment rules', () => evaluateAssignmentRules(table, row))
      }
      const event = isNew ? 'after_insert' : 'on_update'
      await step(`the webhooks (${event})`, () => evaluateWebhooks(event, table, given))
    }
    if (!connected) await step('the after_commit hooks', async () => {
      if (await hasHooks('after_commit', table)) await runHooks('after_commit', { ...ctx, row: await given(), old, tx: sql })
    })
  })
}

async function storeRow(tx: HookContext['tx'], store: RowStore): Promise<Row> {
  if ('elsewhere' in store) return store.elsewhere()
  if ('insert' in store) {
    const [inserted] = await tx`insert into ${tx(store.into)} ${tx(store.insert as Record<string, never>)} returning *`
    return inserted as Row
  }
  const [updated] = await tx`
    update ${tx(store.in)} set ${tx(store.update as Record<string, never>)} where ${tx(store.key)} = ${store.id} returning *`
  return updated as Row
}

/** What a step of the platform's own says about itself, beside the columns it sets. */
export interface StoredRowStep {
  /** Who and when (updated_by, updated_at), for a step that says so. */
  stamp?: Row
  /** Submitting or cancelling: the step's own hooks and notices run (SaveSteps.step). */
  step?: SaveSteps['step']
  /** Why nothing follows the step's commit (SaveSteps.quiet). */
  quiet?: string
  /** What is stored with the row, before the after hooks run: a rename's lines and links follow the row here. */
  alongside?: () => Promise<void>
  /** The row as the after hooks and what follows the commit see it, when the step changed more than its own columns
   *  show: a renamed row's lines name their new parent. */
  shown?: (row: Row) => Row
}

/**
 * A step of the platform's own (a workflow action, an assignment rule's stamp, submit and cancel, a rename) changes a stored row,
 * already locked in `tx`, through the whole trigger chain. The hooks and scripts see `whole`, the row with its lines, as
 * it will be, and may refuse it. Only the columns in `set` and the stamp are stored, whatever a hook changes: the step
 * is not a person's edit, so it opens no other column; a change a hook makes to another column is named in a warning.
 */
export async function changeStoredRow(tx: HookContext['tx'], meta: TableMeta, whole: Row, user: string, set: Row, step: StoredRowStep = {}): Promise<Row> {
  const stamp = step.stamp ?? {}
  const asked: Row = { ...whole, ...set, ...stamp }
  const ctx: HookContext = { row: { ...asked }, old: whole, meta, user, isNew: false, tx }
  const relation = await tableRelation(meta.name)
  return saveRow(ctx, {
    scripts: true,
    ...(step.step ? { step: step.step } : {}),
    ...(step.quiet ? { quiet: step.quiet } : {}),
    store: async () => {
      // So an app's author can find out: a hook's change to the row is not stored by this step.
      const dropped = meta.columns.map((c) => c.column_name).filter((name) => !sameValue(ctx.row[name], asked[name]))
      if (dropped.length)
        console.warn(`[row-write] ${meta.name} ${String(whole[meta.row_key])}: a hook or script changed ${dropped.join(', ')} during a step that stores only ${Object.keys(set).join(', ')}; that change is not stored`)
      return { update: { ...set, ...stamp }, in: relation, key: meta.row_key, id: String(whole[meta.row_key]) }
    },
    // The row as the after hooks, and what follows the commit, see it: `whole` with what the step stored. Not the
    // stored row itself, which carries the columns that never leave the server.
    stored: async (updated) => {
      await step.alongside?.()
      const row = { ...whole, ...only(updated, [...Object.keys(set), ...Object.keys(stamp)]) }
      return step.shown ? step.shown(row) : row
    },
  })
}

/** The named columns of a row. */
export const only = (row: Row, columns: string[]): Row => Object.fromEntries(columns.filter((name) => name in row).map((name) => [name, row[name]]))

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a instanceof Date ? a.toISOString() : (a ?? null)) === JSON.stringify(b instanceof Date ? b.toISOString() : (b ?? null))
