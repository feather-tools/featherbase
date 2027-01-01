// #1819: a list with nothing declared. Its columns, groups, words, in-row changes and drops come from the Table: every
// read and save goes through the page's PlatformCalls, so the server decides what this person sees and may change. A
// page that says a piece of its own gets that one instead.
import { useRef, useState, type ReactNode } from 'react'
import type { TableViewSettings } from 'shared'
import { cx } from '../cx'
import { ChevronDown, RotateCcw } from '../icons'
import { dataColumns, isTickColumn, linkRowsTable, listDefaultsWith, listFields, listOrder, tableLabel, viewColumns, type ListColumn, type ListTableMeta } from '../list-columns'
import { usePlatform, usePlatformChange, usePlatformRead } from '../platform'
import { metaPath } from '../platform-reads'
import { RecordLink } from '../RecordLink'
import { recordPath } from '../Retirement'
import { RoundTick } from '../RoundTick'
import { useOpeningAnswer } from '../saved-choice'
import { kindOfColumnType } from '../TableLook'
import { changeable, saveAsShown, tablePath, viewRowsPath, type ViewMeta, type ViewRows } from '../table-views'
import { AddBox } from './AddBox'
import { ChangeSaid, useChanges } from './changes'
import { OneList } from './OneList'
import { ChangeButton, IconButton } from './parts'
import { ChoiceMenu, PersonMenu, anchorOf } from './PickMenu'
import { noGroups } from './groupings'
import { sortRows } from './rules'
import type { Anchor, ListAt, ListHeader, ListPlace, ListRoom, PlainRow, RecordColumn, RecordGroup, RecordGrouping, TablePieces } from './types'
import { isBlank, isPersonColumn, useValues } from './values'

/** How many rows are read. The server counting groups and sending the first rows of each is the next step (#1819). */
const MOST = 500
const NOT_ANSWERED = 'That did not go through. Try again.'
/** How wide a column wants to be, in pixels: with less room the last ones step aside. The open record has them all. */
const WANTS = 150

type Meta = ListTableMeta & ViewMeta & { creatable_columns?: string[]; view_of?: string | null }
/** Words go straight into these. */
const WORDS = ['Data', 'Text', 'Long Text']
interface Change { row: PlainRow; column: ListColumn; at: Anchor }
const INK = 'min-w-0 [&_a]:text-ink [&_a:hover]:text-action'
const same = (a: unknown, b: unknown) => (isBlank(a) ? isBlank(b) : typeof b === 'boolean' ? Boolean(a) === b : String(a) === String(b))

export function PlainList(given: TablePieces) {
  // What a page names and leaves undefined it has not said.
  const props = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as unknown as TablePieces
  const { table } = props, meta = usePlatformRead<Meta>(metaPath(table))
  // Not waited for: its columns and order come in when it does, unless the person has begun by then.
  const [tableDefault] = useOpeningAnswer<{ default: { settings?: TableViewSettings } | null }>(`/api/table_view_default/${encodeURIComponent(table)}`)
  if (meta.error && !meta.data) return <p role="alert" className="m-0 p-5 text-sm text-negative">This Table could not be read.</p>
  if (!meta.data) return <p className="m-0 p-5 text-sm text-ink-muted">Loading…</p>
  return <Listed {...props} meta={meta.data} columnsFrom={tableDefault?.default?.settings ?? {}} />
}

function Listed({ meta, columnsFrom, table, where, onDrop, adds, ...own }: TablePieces & { meta: Meta; columnsFrom: TableViewSettings }) {
  const calls = usePlatform(), changed = usePlatformChange()
  const { said, run, undo } = useChanges(() => changed(tablePath(table)))
  const [changing, setChanging] = useState<Change | null>(null)
  const shown = viewColumns(meta, {}, listDefaultsWith(meta, columnsFrom)), [lead, ...others] = shown as [ListColumn, ...ListColumn[]]
  const groupable: ListColumn[] = dataColumns(meta).filter((c) => c.column_type === 'Choice' || isTickColumn(c) || (c.column_type === 'Reference' && linkRowsTable(c)))
    .map((c) => ({ ...c, label: c.label ?? c.column_name, reference_base: c.reference_base ?? null }))
  const every = [...shown, ...groupable.filter((g) => !shown.some((c) => c.column_name === g.column_name))]
  const read = usePlatformRead<ViewRows>(viewRowsPath(table, meta, {
    // Its own time too, so that it can be sorted by it, shown or not.
    fields: [...listFields(every), ...(meta.data_source ? [] : ['created_at'])], changing: groupable.map((c) => c.column_name), filters: where && [...where], orderBy: listOrder(meta, null, columnsFrom.sort).orderBy ?? 'row_id asc', limit: MOST,
  }), { topics: [tablePath(table)], live: { table } })
  // Asked anew (another condition, other columns), the last answer stays until the next one: the open record is not lost.
  const last = useRef(read.data)
  if (read.data) last.current = read.data
  const answer = read.data ?? (read.error ? undefined : last.current), rows = (answer?.data ?? []) as PlainRow[]

  // ---- What is open: a row of the list, one that has just left it, or one a link names and the list leaves out
  const [kept, setKept] = useState<ListPlace>({ open: null, full: false, layout: null, group: null }), place = own.place ?? kept, { open } = place
  const seen = useRef<PlainRow>(null), listed = open ? rows.find((row) => row.row_id === open) : undefined
  if (listed) seen.current = listed
  const other = usePlatformRead<PlainRow>(open && answer && !listed ? recordPath(table, open) : null, { topics: [tablePath(table)] })
  const find = (id: string) => (id !== open ? undefined : other.data ?? (seen.current?.row_id === id ? seen.current : undefined))
  const finding = other.loading && !other.error
  const values = useValues(table, rows, every)
  const may = new Map(groupable.map((c) => [c.column_name, changeable(answer, c.column_name)]))
  const mayChange = (row: PlainRow, column: ListColumn) => may.get(column.column_name)?.has(row.row_id) ?? false
  const nameOf = own.nameOf ?? ((row: PlainRow) => values.words(row, lead) || row.row_id)

  if (read.error && !read.data) return <p role="alert" className="m-0 p-5 text-sm text-negative">The rows could not be read.</p>
  if (!answer) return <p className="m-0 p-5 text-sm text-ink-muted">Loading…</p>

  /** One value of one row: an ordinary save, as of the row this list showed. Its Undo leaves alone what somebody else has written since. */
  function save(row: PlainRow, column: ListColumn, value: unknown, says: string): Promise<boolean> {
    setChanging(null)
    const name = column.column_name, was = row[name] ?? null, title = nameOf(row)
    return run(async () => {
      const refused = await saveAsShown(calls, table, row, { [name]: value }, NOT_ANSWERED)
      if (refused) throw new Error(refused)
      return { words: `"${title}" now has ${column.label}: ${says}`, undo: async () => {
        const now = await calls.get<PlainRow>(recordPath(table, row.row_id))
        if (!same(now[name], value)) throw new Error(`"${title}" has been changed since, so it was not undone`)
        const refused = await saveAsShown(calls, table, now, { [name]: was }, NOT_ANSWERED)
        if (refused) throw new Error(refused)
      } }
    })
  }

  // ---- What a row says
  const title = (row: PlainRow, whole = false) => <span className={cx(INK, whole ? 'flex-1 wrap-anywhere' : 'block truncate')}><RecordLink table={table} rowId={row.row_id} name={nameOf(row)} onNavigate={() => undefined} /></span>
  /** A value in the row, and the way to change it there where this person may. */
  function cell(row: PlainRow, column: ListColumn): ReactNode {
    const says = values.draw(row, column), free = mayChange(row, column), label = `${column.label} of ${nameOf(row)}`
    const change = (from: Element) => setChanging({ row, column, at: anchorOf(from) })
    if (isTickColumn(column)) return <RoundTick checked={Boolean(row[column.column_name])} label={label} disabled={!free} onChange={(on) => void save(row, column, on, on ? 'Yes' : 'No')} />
    if (column.column_type === 'Choice' && free) return <ChangeButton label={`Change ${label}`} testid={`cell-${column.column_name}`} menu="menu" onOpen={change}>{says ?? <span className="text-ink-subtle">Choose</span>}</ChangeButton>
    // A person's name is a link to them, so what changes it stands beside it.
    if (isPersonColumn(column) && free) return says ? <span data-elsewhere className="group/person flex min-w-0 items-center"><span className="min-w-0 truncate">{says}</span>
      <button type="button" aria-label={`Change ${label}`} title={`Change ${label}`} aria-haspopup="dialog" data-testid={`cell-${column.column_name}`} onClick={(e) => change(e.currentTarget)}
        className="ml-0.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control border-0 bg-transparent text-ink-subtle hover:!bg-fill hover:!text-ink focus-visible:outline-2 focus-visible:outline-focus"><ChevronDown size={14} aria-hidden /></button></span>
      : <ChangeButton label={`Change ${label}`} testid={`cell-${column.column_name}`} onOpen={change}><span className="text-ink-subtle">Choose</span></ChangeButton>
    return says && <span data-elsewhere={column.column_type === 'Reference' ? '' : undefined} className="block truncate">{says}</span>
  }
  const kinds = (column: ListColumn) => kindOfColumnType(column.column_type)
  const columns = shown.map((column, i): RecordColumn<PlainRow> => ({
    name: column.column_name, label: column.label, kind: kinds(column), newestFirst: kinds(column) === 'date',
    width: i === 0 ? undefined : isTickColumn(column) ? '5rem' : isPersonColumn(column) ? '20%' : column.column_type === 'Reference' ? '16%' : kinds(column) === 'text' ? undefined : '9rem',
    shows: (room) => i === 0 || i < Math.max(2, Math.floor(room.width / WANTS)),
    sort: (row) => (kinds(column) === 'text' ? values.words(row, column) : kinds(column) === 'date' ? row[column.column_name] as string : isBlank(row[column.column_name]) ? null : Number(row[column.column_name])),
    cell: (row) => (i === 0 ? title(row) : cell(row, column)),
  }))
  const card = (row: PlainRow, room: ListRoom) => {
    const says = others.filter((c) => c.column_name !== room.group && !isTickColumn(c) && !isBlank(row[c.column_name])).slice(0, 3)
    return <span className="grid min-w-0 flex-1 gap-1">{title(row, true)}
      {says.length > 0 && <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">{says.map((c) => <span key={c.column_name} title={c.label} data-elsewhere={c.column_type === 'Reference' ? '' : undefined} className="min-w-0 truncate">{values.draw(row, c)}</span>)}</span>}</span>
  }

  // ---- Its groups
  function groupsBy(column: ListColumn, rows: PlainRow[], board: boolean): RecordGroup<PlainRow>[] {
    const name = column.column_name, by = new Map<string, PlainRow[]>()
    const keyOf = (row: PlainRow) => (isTickColumn(column) ? String(Boolean(row[name])) : isBlank(row[name]) ? '' : String(row[name]))
    for (const row of rows) { const key = keyOf(row); if (!by.has(key)) by.set(key, []); by.get(key)!.push(row) }
    const choices = column.column_type === 'Choice' ? (meta.columns.find((c) => c.column_name === name)?.choices ?? '').split('\n').map((x) => x.trim()).filter(Boolean) : isTickColumn(column) ? ['true', 'false'] : []
    // Those with an order of their own keep it, also a value no longer offered after them; links go by name. Nothing comes last.
    const rest = sortRows([...by.keys()].filter((key) => key && !choices.includes(key)), 'asc', (key) => values.words(by.get(key)![0]!, column))
    return [...choices, ...rest, ''].filter((key) => by.has(key) || (board && choices.includes(key))).map((key) => {
      const value = key === '' ? null : isTickColumn(column) ? key === 'true' : key, like = { row_id: '', [name]: value } as PlainRow, first = by.get(key)?.[0] ?? like
      const words = key === '' ? `No ${column.label}` : values.words(first, column) || '…'
      return { key: `${name}:${key}`, title: words, value, rows: by.get(key) ?? [], heading: key === '' || isTickColumn(column) ? undefined : <span className="min-w-0 truncate">{values.draw(first, column)}</span> }
    })
  }
  const groupings: RecordGrouping<PlainRow>[] = [
    noGroups(),
    ...groupable.map((column): RecordGrouping<PlainRow> => ({
      name: column.column_name, label: column.label, groups: (rows, { board }) => groupsBy(column, rows, board), mayDrop: (row) => mayChange(row, column),
      drop(row, group, at) {
        const saves = () => save(row, column, group.value ?? null, group.value === null ? 'nothing' : group.title)
        if (onDrop) onDrop({ row, grouping: column.column_name, value: group.value ?? null, at, save: saves })
        else void saves()
      },
    })),
  ]
  const fresh = new Set(meta.creatable_columns ?? []), maySay = fresh.has(lead.column_name) && WORDS.includes(lead.column_type) && meta.id_pattern !== 'prompt' && !meta.data_source
  const further = others.filter((c) => fresh.has(c.column_name) && !c.table_column).slice(0, 4).map((c) => c.column_name)
  // A list that keeps to one value adds rows with it, so that they stay in the list.
  const fixed = Object.fromEntries((where ?? []).filter(([column, is]) => is === '=' && fresh.has(column)).map(([column, , value]) => [column, value]))
  const header = (at: ListAt): ListHeader => {
    const says = typeof own.header === 'function' ? own.header(at) : own.header
    return {
      // Beside another list's search or by itself, it is the same box. A Table whose rows are numbered by hand needs its form.
      entry: adds !== false && maySay && <AddBox noun={own.recordLabel ?? tableLabel(meta.name, meta)} table={table} column={lead.column_name} fields={adds?.fields ?? further} set={fixed} testid="add-row" />,
      note: <span className="shrink-0 text-sm text-ink-subtle" data-testid="note">{rows.length}{rows.length === MOST && '+'}</span>, ...says,
      more: <>{says?.more}{at.toDefault && <IconButton label="Back to the page's default" testid="to-default" onClick={at.toDefault}><RotateCcw size={15} aria-hidden /></IconButton>}</>,
      under: <>{says?.under}{rows.length === MOST && <p className="m-0 px-3.5 pb-2 text-sm text-ink-muted">Only the first {MOST} are listed, counted and searched.</p>}</>,
    }
  }
  const { row, column, at } = changing ?? {}, choices = column && meta.columns.find((c) => c.column_name === column.column_name)?.choices
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <OneList list={{
        name: table, label: tableLabel(table, meta), columns, groupings, card, search: (row) => [row.row_id, ...every.map((c) => values.words(row, c))],
        empty: { title: 'Nothing here yet', body: 'Records appear here as they are added.' }, settled: said, starTable: meta.view_of ?? table, ...own, table, rows, nameOf, header, place, find,
        onMove: (to, replace) => { setKept((now) => ({ ...now, ...to })); own.onMove?.(to, replace) },
        // Kept here unless the page gives a place of its own: only then does the page's address lead to the record.
        addressed: own.addressed ?? Boolean(own.place),
        ...(finding && { missing: { title: 'Loading\u2026', body: '' } }),
      }} />
      <ChangeSaid said={said} onUndo={() => void undo()} />
      {row && column && at && (isPersonColumn(column)
        ? <PersonMenu anchor={at} onClose={() => setChanging(null)} onPick={(id, name) => void save(row, column, id, name)} />
        : <ChoiceMenu anchor={at} label={column.label} onClose={() => setChanging(null)}
          options={(choices ?? '').split('\n').map((x) => x.trim()).filter(Boolean).map((value) => ({ value, label: values.words({ row_id: '', [column.column_name]: value }, column), on: same(row[column.column_name], value) }))}
          onPick={(label, i) => void save(row, column, (choices ?? '').split('\n').map((x) => x.trim()).filter(Boolean)[i], label)} />)}
    </div>
  )
}
