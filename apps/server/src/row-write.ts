import { runHooks, type HookContext } from './controllers'
import type { TableMeta } from './meta'
import { runDocEventScripts } from './server-scripts'
import { tableRelation } from './table-engine'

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
//   3. After the commit. Email Rules, webhooks and the after_commit hooks, which can no longer undo the save. Each
//      caller still runs this zone itself (afterDocumentCommit); it is not in saveRow yet.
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
  const row = await storeRow(ctx.tx, await steps.store())
  ctx.row = (await steps.stored?.(row)) ?? { ...row }
  if (ctx.isNew) await runHooks('after_insert', ctx)
  await runHooks('after_save', ctx)
  await runHooks('on_update', ctx)
  if (steps.scripts) await runDocEventScripts('after_save', table, ctx.row, ctx.tx)
  return row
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

/**
 * A step of the platform's own (a workflow action, an assignment rule's stamp) changes a stored row, already locked in
 * `tx`, through the whole trigger chain. The hooks and scripts see `whole`, the row with its lines, as it will be, and
 * may refuse it. Only the columns in `set` and `stamp` are stored, whatever a hook changes: the step is not a person's
 * edit, so it opens no other column; a change a hook makes to another column is named in a warning. `stamp` is who and when (updated_by, updated_at), for a step that says so.
 */
export async function changeStoredRow(tx: HookContext['tx'], meta: TableMeta, whole: Row, user: string, set: Row, stamp: Row = {}): Promise<Row> {
  const asked: Row = { ...whole, ...set, ...stamp }
  const ctx: HookContext = { row: { ...asked }, old: whole, meta, user, isNew: false, tx }
  const relation = await tableRelation(meta.name)
  return saveRow(ctx, {
    scripts: true,
    store: async () => {
      // So an app's author can find out: a hook's change to the row is not stored by this step.
      const dropped = meta.columns.map((c) => c.column_name).filter((name) => !sameValue(ctx.row[name], asked[name]))
      if (dropped.length)
        console.warn(`[row-write] ${meta.name} ${String(whole[meta.row_key])}: a hook or script changed ${dropped.join(', ')} during a step that stores only ${Object.keys(set).join(', ')}; that change is not stored`)
      return { update: { ...set, ...stamp }, in: relation, key: meta.row_key, id: String(whole[meta.row_key]) }
    },
    stored: async (updated) => ({ ...whole, ...updated }),
  })
}

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a instanceof Date ? a.toISOString() : (a ?? null)) === JSON.stringify(b instanceof Date ? b.toISOString() : (b ?? null))
