import { annotateHistory, latestVersion, mayResolve } from '../import-corrections'
import { actionTransaction } from '../action-transaction'
// Spec 0005: revert an import run, row by row. RVT-R2's contract:
// POST /api/table/:table:import-revert { run_id, dry_run?, override? }.
//
// The mechanism, in one breath: RVT-R1 recorded every row the run wrote
// with the updated_at stamp the write left; a row whose stamp still
// matches had the import as its last writer, so an update restores the
// before-values from the version row the run produced, and an insert is
// deleted. A moved stamp means someone edited after the import — the row
// is SKIPPED and named (owner ruling 2026-08-11), unless the caller's
// `override` names it, which is only ever a second, explicit act (RVT-R5;
// the wizard offers it listing exactly the skipped rows). Everything runs
// the full save lifecycle — a revert is saveDoc updates and deleteDoc
// deletes, never raw SQL — so the revert itself is versioned (RVT-H1's
// recovery path).
import { AppError, errorMessage, orWhenRefused } from '../errors'
import { deleteDoc, saveDoc, getDoc } from '../document'
import { isTheAddedRow, putBack, runParts, touchedBy, writtenRows, type StoredRow } from '../import-runs'
import { ROW_KEY, getMeta, type TableMeta } from '../meta'
import { ownsRow } from '../own-rows'
import { assertPermission, checkUserPermissions, getScopeMap, includesColumn, isPrivileged, isSharedWith, ownRowPeople, permissionScope, permittedColumns } from '../permissions'
import { rowInPlaces } from '../place-scope'
import { registerCollectionAction } from '../actions'
import { sql } from '../db'
import { tableName, tableRelation } from '../table-engine'
import { platformRelation } from '../platform-schema'
import type { TouchedRow } from './collection-import'

type SkipReason =
  | 'edited-after'
  | 'put-back'
  | 'row-deleted'
  | 'already-gone'
  | 'unchanged'
  | 'no-version-trail'

interface Skip {
  row_id: string
  reason: SkipReason
}

/** What each column a run changed in one row held before it. */
type Before = Record<string, unknown>

interface Plan<Row extends CurrentRow = StoredRow> {
  restores: { touched: TouchedRow; current: Row }[]
  deletes: { touched: TouchedRow; current: Row }[]
  skipped: Skip[]
}

type CurrentRow = Pick<StoredRow, 'updated_at' | 'created_by'>

const stampMatches = (t: TouchedRow, current: CurrentRow): boolean =>
  new Date(t.stamp).getTime() === current.updated_at.getTime()

// RVT-R3 + RVT-R4 as one decision table: for each recorded row, exactly one
// of restore / delete / skip(reason). Pure — the caller supplies current
// state; nothing here reads or writes.
export function planRevert<Row extends CurrentRow>(
  recorded: TouchedRow[],
  current: Map<string, Row>,
  override: Set<string>,
  trackChanges: boolean,
  /** Rows an earlier undo of this run already put back. */
  back: Set<string> = new Set(),
): Plan<Row> {
  const plan: Plan<Row> = { restores: [], deletes: [], skipped: [] }
  for (const t of recorded) {
    const cur = current.get(t.row_id)
    if (t.action === 'inserted') {
      if (!cur) plan.skipped.push({ row_id: t.row_id, reason: 'already-gone' })
      else if (stampMatches(t, cur) || override.has(t.row_id))
        plan.deletes.push({ touched: t, current: cur })
      else plan.skipped.push({ row_id: t.row_id, reason: 'edited-after' })
      continue
    }
    // action === 'updated'
    if (!cur) plan.skipped.push({ row_id: t.row_id, reason: 'row-deleted' })
    else if (back.has(t.row_id)) plan.skipped.push({ row_id: t.row_id, reason: 'put-back' })
    else if (!stampMatches(t, cur) && !override.has(t.row_id))
      plan.skipped.push({ row_id: t.row_id, reason: 'edited-after' })
    else if (!trackChanges) plan.skipped.push({ row_id: t.row_id, reason: 'no-version-trail' })
    else if (!t.version) plan.skipped.push({ row_id: t.row_id, reason: 'unchanged' })
    else plan.restores.push({ touched: t, current: cur })
  }
  return plan
}

const NOT_YOURS = 'This import wrote rows you may not change back, so you cannot undo it.'

// RVT-R6: the whole-request permission gate, before any write and before a
// dry run reports. Restores need write, on every column they put back, and
// deletes need delete; each row is judged as its own save or delete would
// judge it (#1667). A row the person can't read is refused alike, and no
// refusal names a row.
async function assertRevertPermitted(user: string, meta: TableMeta, plan: Plan, told: Set<string>, before: Map<string, Before>): Promise<void> {
  const table = meta.name
  const scopes = await getScopeMap(user)
  const privileged = await isPrivileged(user)
  const within = async (row: StoredRow) => privileged || await orWhenRefused(async () => {
    checkUserPermissions(user, meta, row, scopes)
    return rowInPlaces(table, user, row)
  }, () => false)
  const refuse = () => { throw new AppError('PermissionError', NOT_YOURS) }

  const changes = await permissionScope(user, table, 'write')
  for (const { touched, current } of plan.restores) {
    if (!told.has(touched.row_id)) refuse()
    if (privileged && changes === 'all') continue
    if (await isSharedWith(user, table, touched.row_id, 'write')) continue
    if (changes === 'none') await assertPermission(user, table, 'write')
    if (changes !== 'all' && !ownsRow(user, await ownRowPeople(user, table, 'write'), current)) refuse()
    if (!await within(current)) refuse()
    const writable = await permittedColumns(user, table, 'write', current)
    const put = new Set(Object.keys(before.get(touched.row_id)!))
    // Columns only the platform writes go back with the rest (see managedValues below).
    if (meta.columns.some((c) => put.has(c.column_name) && !c.read_only && !includesColumn(writable, c))) refuse()
  }
  const removes = await permissionScope(user, table, 'delete')
  for (const { touched, current } of plan.deletes) {
    if (removes === 'none') await assertPermission(user, table, 'delete')
    if (removes !== 'all' && !ownsRow(user, await ownRowPeople(user, table, 'delete'), current)) refuse()
    if (!told.has(touched.row_id) || !await within(current)) refuse()
  }
}

registerCollectionAction('import-revert', {
  effect: 'write',
  description:
    'Revert an import run ({ run_id }): rows the run updated get their ' +
    'prior values back from the version trail, rows it inserted are ' +
    'deleted; rows edited after the import are skipped and named, unless ' +
    'listed in override. With dry_run: true, reports the plan and writes ' +
    'nothing. Returns { restored, deleted, skipped, failed }, and ' +
    'skipped_unseen where it left rows the caller cannot read.',
  handler: async ({ table, args, user }) => {
    const runId = args.run_id
    if (typeof runId !== 'string' || !runId)
      throw new AppError('ValidationError', 'Expected { run_id }')
    const overrideArg = args.override ?? []
    if (!Array.isArray(overrideArg) || overrideArg.some((n) => typeof n !== 'string'))
      throw new AppError('ValidationError', 'override must be an array of row ids')

    const meta = await getMeta(table)
    if (meta.kind !== 'table')
      throw new AppError('ValidationError', `Cannot revert an import on a ${meta.kind} Table`)
    if (meta.data_source)
      throw new AppError(
        'ValidationError',
        `${table} is bound to data source ${meta.data_source}; imports there are not revertable`,
      )

    // RVT-R2: resolve the run across ALL its parts that this person may see.
    const parts = await runParts(user.row_id, table, runId)
    const recorded = touchedBy(parts)
    if (!recorded.length)
      throw new AppError(
        'ValidationError',
        `Import run ${runId} recorded no written rows (runs from before revert existed cannot be reverted)`,
      )

    const { stored, told } = await writtenRows(user.row_id, meta, parts, { whole: true })
    const override = new Set(overrideArg as string[])
    // A row they can't read is not confirmed as one this run wrote.
    for (const name of override)
      if (!told.has(name))
        throw new AppError('ValidationError', `override names ${name}, which this run never wrote`)

    // A row made later under an added row's id is not the import's to delete.
    const current = new Map(stored)
    for (const t of recorded) if (t.action === 'inserted' && !isTheAddedRow(t, stored.get(t.row_id))) current.delete(t.row_id)
    // #1966: a row somebody has deleted since is gone to this undo too. It stays where deleted rows are kept.
    for (const [id, row] of stored) if ((row as { retired_at?: unknown }).retired_at != null) current.delete(id)
    const plan = planRevert(recorded, current, override, meta.track_changes, await putBack(table, runId, recorded.flatMap((t) => (t.version ? [t.row_id] : []))))

    // Before-values for every restore, in one read. Without them (a version
    // is a normal table row, and can go) a restore would fabricate data.
    const versionsOf = new Map(recorded.map((t) => [t.row_id, t.versions]))
    const versionIds = plan.restores.flatMap((r) => versionsOf.get(r.touched.row_id)!)
    const changes = new Map((versionIds.length ? await sql`select row_id, data from version where row_id = any(${versionIds})` : [])
      .flatMap((v) => (v.data?.changed ? [[String(v.row_id), v.data.changed as [string, unknown, unknown][]] as const] : [])))
    const before = new Map<string, Before>()
    for (const { touched: { row_id } } of plan.restores) {
      const written = versionsOf.get(row_id)!.map((v) => changes.get(v))
      // A row written twice goes back to before the first: the earliest value of each column is set last.
      if (written.every((c) => c !== undefined)) before.set(row_id, Object.fromEntries(written.reverse().flatMap((c) => c!.map(([column, was]) => [column, was]))))
    }
    plan.restores = plan.restores.filter(({ touched }) => {
      const known = before.has(touched.row_id)
      if (!known) plan.skipped.push({ row_id: touched.row_id, reason: 'no-version-trail' })
      return known
    })

    await assertRevertPermitted(user.row_id, meta, plan, told, before)
    const conflicts = await sql`select ref_name, field from featherbase.import_conflict where ref_table = ${table} and run_id = ${runId} and closed is not true`
    for (const conflict of conflicts) {
      const row = await orWhenRefused(() => getDoc(table, String(conflict.ref_name), user.row_id), async () => {
        // The row may have gone, and its conflict with it. The refusal does not say which (#1740), so it is looked up.
        const [there] = await sql`select 1 from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${String(conflict.ref_name)}`
        if (!there) return null
        throw new AppError('PermissionError', NOT_YOURS)
      }, ['PermissionError', 'NotFoundError'])
      if (row && !(await mayResolve(meta, row, String(conflict.field), user.row_id)))
        throw new AppError('PermissionError', 'You cannot undo conflicts on this field of this row')
    }

    // Rows left alone are named only to someone who can read them.
    const skipped = plan.skipped.filter((s) => told.has(s.row_id))
    const unseen = skipped.length < plan.skipped.length ? { skipped_unseen: true } : {}

    if (args.dry_run)
      return {
        dry_run: true,
        restored: plan.restores.length,
        deleted: plan.deletes.length,
        skipped,
        ...unseen,
        failed: [],
      }

    let restored = 0
    let deleted = 0
    const failed: { row_id: string; message: string }[] = []
    for (const r of plan.restores) {
      const values: Record<string, unknown> = { [ROW_KEY]: r.touched.row_id, ...before.get(r.touched.row_id) }
      // The optimistic-concurrency stamp updateDoc demands — the row we
      // planned against, as ISO so milliseconds survive (spec 0004 lesson).
      values.updated_at = r.current.updated_at.toISOString()
      try {
        // The restore is the import's own undoing, not a person's correction:
        // a later import of the same value updates the field again.
        await actionTransaction(async () => {
          const previous = await latestVersion(table, r.touched.row_id)
          // Before-values come only from the system-written Version record,
          // not request args. Undo must restore managed columns as well.
          const managedValues = Object.fromEntries(meta.columns.filter(c => c.read_only && Object.hasOwn(values, c.column_name)).map(c => [c.column_name, values[c.column_name]]))
          const saved = await saveDoc(table, values, user.row_id, 'upsert', { managedValues })
          await annotateHistory(meta, saved, user.row_id, previous, { import_revert: runId })
        })
        restored++
      } catch (err) {
        failed.push({ row_id: r.touched.row_id, message: errorMessage(err) })
      }
    }
    for (const d of plan.deletes) {
      try {
        await deleteDoc(table, d.touched.row_id, user.row_id, {
          expectUpdatedAt: d.current.updated_at.toISOString(), asIfNever: true,
        })
        deleted++
      } catch (err) {
        failed.push({ row_id: d.touched.row_id, message: errorMessage(err) })
      }
    }

    // J1.5: the run's log entries record the revert. System-written like the
    // log itself; best-effort for the same reason writeImportLog is. A run
    // stays open while there is more of it to undo: rows refused now, or
    // edited rows nobody was asked about (nothing else was there to undo, or
    // the person can't see them).
    const undid = restored + deleted > 0
    const askable = plan.skipped.some((s) => s.reason === 'edited-after' && (!undid || !told.has(s.row_id)))
    const done = !failed.length && !askable
    if (undid || done)
      await sql`update featherbase.import_conflict set closed = true where ref_table = ${table} and run_id = ${runId}`
    if (done)
      await sql`
        update ${sql(platformRelation(tableName('Import Log')))}
        set reverted_at = ${new Date().toISOString()} where row_id = any(${parts.map((p) => p.row_id)})`.catch(() => {})

    return { restored, deleted, skipped, ...unseen, failed }
  },
})
