// #1977: where a JSON dataset keeps its loads: every row as jsonb in
// `app_dataset_row`, under its load's id. No Table names it, so no generic
// read or export reaches these rows; they go with their `dataset_snapshot` row.
import { sql } from './db'
import { storedRowJson, type DatasetGuard, type GuardCounts } from './app-datasets'
import type { DatasetStore } from './dataset-loads'

/** The whitespace a JavaScript trim removes, as a Postgres regex class:
 *  `\s` alone is locale-dependent in Postgres and misses U+00A0. */
const SPACE = '[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]'
const TRIM = `^${SPACE}+|${SPACE}+$`

/**
 * #676 (Codex rounds 1 and 2): the one definition of a stored row's period,
 * read by every period aggregate: its text, trimmed of whitespace, and null
 * when nothing is left. So a blank period is a missing one, never a new one,
 * and a padded period (a source's char(n), say) is the period it pads. Text
 * shaping does not trim, so this is the only place "blank" is defined.
 */
const periodValue = (column: string) => sql`nullif(regexp_replace(row->>${column}, ${TRIM}, '', 'g'), '')`

/**
 * A stored snapshot's counts for its guards, in one pass over its rows.
 * #676: a total is summed in SQL numeric from each value's JSON decimal
 * text and returned as text, so it is exact; a period is read as text, as
 * the snapshot stores it.
 */
async function guardCounts(snapshotId: string, guards: readonly DatasetGuard[]): Promise<GuardCounts> {
  const columns = [...new Set(guards.flatMap((guard) => (guard.column ? [guard.column] : [])))]
  const periods = [...new Set(guards.flatMap((guard) => (guard.within ? [guard.within] : [])))]
  const parts = [
    ...columns.map((column, i) => sql`, count(*) filter (where coalesce((row->>${column})::numeric, 0) <> 0) as ${sql(`c${i}`)}
      , coalesce(sum((row->>${column})::numeric), 0)::text as ${sql(`s${i}`)}`),
    ...periods.map((column, i) => {
      const period = periodValue(column)
      return sql`, count(distinct ${period}) as ${sql(`pd${i}`)}
        , count(*) filter (where ${period} is null) as ${sql(`pe${i}`)}, min(${period}) as ${sql(`pv${i}`)}`
    }),
  ]
  const [counted] = await sql`
    select count(*) as rows ${parts.length ? parts.reduce((all, one) => sql`${all} ${one}`) : sql``}
    from app_dataset_row where snapshot_id = ${snapshotId}`
  return {
    rows: Number(counted.rows),
    nonZero: Object.fromEntries(columns.map((column, i) => [column, Number(counted[`c${i}`])])),
    sums: Object.fromEntries(columns.map((column, i) => [column, String(counted[`s${i}`])])),
    periods: Object.fromEntries(periods.map((column, i) => {
      const distinct = Number(counted[`pd${i}`])
      const empty = Number(counted[`pe${i}`])
      return [column, { distinct, empty, value: distinct === 1 && empty === 0 ? String(counted[`pv${i}`]) : null }]
    })),
  }
}

/** Rows written by one statement. */
const CHUNK = 2000

export const jsonStore: DatasetStore = {
  async write(_target, dataset, snapshot, chunks) {
    let count = 0
    for await (const chunk of chunks) {
      const rows = storedRowJson(dataset, chunk)
      for (let i = 0; i < rows.length; i += CHUNK)
        await sql`insert into app_dataset_row (snapshot_id, row)
          select ${snapshot}, value::jsonb from unnest(${rows.slice(i, i + CHUNK)}::text[]) as value`
      count += rows.length
    }
    return count
  },
  counts: guardCounts,
  async bytes(snapshot) {
    const [size] = await sql`select coalesce(sum(pg_column_size(row)), 0) as bytes from app_dataset_row where snapshot_id = ${snapshot}`
    return Number(size.bytes)
  },
  async drop(snapshot) {
    await sql`delete from app_dataset_row where snapshot_id = ${snapshot}`
  },
}
