// #1819: what a Table's columns say for a row, in words and as drawn: a linked record as its link, a person with their
// code and role, a choice as a chip. For a list that declares nothing, and for the open record beside it.
import type { ReactNode } from 'react'
import { UNSEEN_ROW, choiceLabel, type RowPeople, type RowPerson } from 'shared'
import { tagClasses } from '../Chip'
import { cellText, type DisplaySettings } from '../display-values'
import { Indicator, isSourceColumn } from '../Indicator'
import { isTickColumn, type ListColumn } from '../list-columns'
import { RowPersonLabel } from '../PersonLabel'
import { usePlatformRead } from '../platform'
import { usePlatformAsks } from '../platform-reads'
import { RecordLink } from '../RecordLink'
import { linkTable, useLinkNames } from '../TableList'
import { tablePath } from '../table-views'
import type { PlainRow } from './types'

const STARTING: DisplaySettings = { app_name: '', date_format: 'dd-mon-yyyy', currency: 'INR', currency_precision: 2, float_precision: 2 }
/** What the platform names people on at most, in one question. */
const PEOPLE_COLUMNS = 12

export const isPersonColumn = (column: ListColumn) => column.column_type === 'Reference' && column.reference_table === 'Person'
export const isBlank = (value: unknown) => value === null || value === undefined || value === ''

export interface Values {
  /** In words, for a search, a sort and a group's name. Empty while a name is on its way. */
  words: (row: PlainRow, column: ListColumn) => string
  draw: (row: PlainRow, column: ListColumn) => ReactNode
}

export function useValues(table: string, rows: PlainRow[], columns: ListColumn[]): Values {
  const settings = usePlatformRead<DisplaySettings>('/api/settings').data ?? STARTING
  const people = columns.filter(isPersonColumn), links = columns.filter((c) => !isPersonColumn(c) && (c.column_type === 'Reference' || c.table_column))
  const ids = rows.map((row) => row.row_id), asks = []
  for (let i = 0; ids.length && i < people.length; i += PEOPLE_COLUMNS) {
    const some = people.slice(i, i + PEOPLE_COLUMNS)
    // `named`: whom the rows name now, so that it is asked again once that changes.
    asks.push({ path: '/api/row_people', body: { table, rows: ids, columns: some.map((c) => c.column_name), named: [...new Set(rows.flatMap((row) => some.map((c) => row[c.column_name] ?? '')))] } })
  }
  const named = usePlatformAsks<RowPeople>(asks, [tablePath(table)]).map((answer) => answer.data)
  // Until a new answer is in, whoever was named elsewhere in the list has their name already.
  const known = new Map<string, RowPerson>(named.flatMap((all) => Object.values(all ?? {}).flatMap((of) => Object.values(of).map((who): [string, RowPerson] => [who.id, who]))))
  const personOf = (row: PlainRow, column: ListColumn) => {
    const own = named.map((all) => all?.[row.row_id]?.[column.column_name]).find((who) => who?.id === row[column.column_name])
    return own ?? known.get(String(row[column.column_name]))
  }
  const linkOf = (row: PlainRow, column: ListColumn) => {
    const into = isBlank(row[column.column_name]) ? null : linkTable(column, row)
    return into ? { table: into, row_id: String(row[column.column_name]) } : null
  }
  const refs = new Map(rows.flatMap((row) => links.flatMap((column) => { const to = linkOf(row, column); return to ? [[`${to.table}\u0000${to.row_id}`, to] as const] : [] })))
  const titles = useLinkNames([...refs.values()])
  const titleOf = (to: { table: string; row_id: string }) => titles.get(`${to.table}\u0000${to.row_id}`)

  function words(row: PlainRow, column: ListColumn): string {
    const value = row[column.column_name]
    if (isBlank(value)) return ''
    if (isPersonColumn(column)) return personOf(row, column)?.name ?? ''
    const to = linkOf(row, column)
    if (to) { const title = titleOf(to); return title === null ? UNSEEN_ROW : title ?? '' }
    if (column.column_type === 'Choice') return choiceLabel(String(value), column.choice_labels)
    return isTickColumn(column) ? (value ? 'Yes' : 'No') : cellText(value, column.column_type, settings)
  }
  function draw(row: PlainRow, column: ListColumn): ReactNode {
    const value = row[column.column_name]
    if (isBlank(value)) return null
    if (isPersonColumn(column)) { const who = personOf(row, column); return who ? <RowPersonLabel person={who} /> : '…' }
    const to = linkOf(row, column)
    if (to) { const title = titleOf(to); return title === undefined ? '…' : <RecordLink table={to.table} rowId={to.row_id} name={title ?? UNSEEN_ROW} canOpen={title !== null && 'ask'} /> }
    if (column.column_type === 'Choice') return isSourceColumn(column.column_name) ? <span className={tagClasses()}>{words(row, column)}</span> : <Indicator value={String(value)} label={words(row, column)} />
    return words(row, column)
  }
  return { words, draw }
}
