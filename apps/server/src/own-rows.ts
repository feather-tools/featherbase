import { linksToPerson } from './app-permission-format'
import { sql } from './db'

// PERM-007: which rows an own-rows grant covers. The one definition, on a
// loaded row and in SQL: the rows a person created, and those that name them
// in one of the grant's person columns. Every path that lists, opens, counts
// or changes rows asks here, so none of them can answer differently.

/** A row as stored. Never the values being sent: nobody may name themselves into a row. */
export type StoredRow = Record<string, unknown>

/** What a caller with no row to judge passes: a row that is nobody's. */
export const NOBODYS_ROW: StoredRow = {}

/** A column missing from `row` names nobody, so a row read in part is refused rather than opened. */
export function ownsRow(user: string, people: readonly string[], row: StoredRow): boolean {
  return row.created_by === user || people.some((column) => row[column] === user)
}

/** ownsRow as a condition on `relation`'s rows. */
export function ownRowsCondition(relation: string, user: string, people: Iterable<string>): ReturnType<typeof sql> {
  let condition = sql`${sql(relation)}.created_by = ${user}`
  for (const column of people) condition = sql`${condition} or ${sql(relation)}.${sql(column)} = ${user}`
  return sql`(${condition})`
}

/** The columns to select for a row that will only be judged: its creator and every column linking to a person. */
export function ownerColumns(meta: { columns: { column_name: string; column_type: string; reference_table?: string | null }[] }): string[] {
  return ['created_by', ...meta.columns.filter(linksToPerson).map((c) => c.column_name)]
}
