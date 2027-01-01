import { afterDocumentCommit, awaitsCommit } from './action-transaction'
import { evaluateAssignmentRules } from './assignment-rules'
import { runHooks, type HookContext } from './controllers'
import { sql } from './db'
import { evaluateEmailRules } from './email-rules'
import type { TableMeta } from './meta'
import { runDocEventScripts } from './server-scripts'
import { isBound } from './sources/dispatch'
import { tableRelation } from './table-engine'
import { evaluateWebhooks } from './webhooks'
import { notifyApproversOfNewRow } from './workflow'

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
//      A failure here is logged, not raised: the save has happened. There is no outbox yet, so what a crash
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
  await afterDocumentCommit(async () => {
    const row = steps.committed ? await steps.committed(stored) : { table, ...seen }
    if (steps.step) {
      await evaluateEmailRules(`on_${steps.step}`, table, row)
      await evaluateWebhooks(`on_${steps.step}`, table, row)
    } else {
      if (isNew) await evaluateEmailRules('on_create', table, row)
      await evaluateEmailRules('on_save', table, row, old)
      if (isNew && !connected) {
        await notifyApproversOfNewRow(table, row, user)
        await evaluateAssignmentRules(table, row)
      }
      await evaluateWebhooks(isNew ? 'after_insert' : 'on_update', table, row)
    }
    if (!connected) await runHooks('after_commit', { ...ctx, row, old, tx: sql })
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
      return { ...whole, ...only(updated, [...Object.keys(set), ...Object.keys(stamp)]) }
    },
  })
}

/** The named columns of a row. */
export const only = (row: Row, columns: string[]): Row => Object.fromEntries(columns.filter((name) => name in row).map((name) => [name, row[name]]))

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a instanceof Date ? a.toISOString() : (a ?? null)) === JSON.stringify(b instanceof Date ? b.toISOString() : (b ?? null))
