// #1676: what is linked to one record, the same in the Admin and on any app's page (#1653): the records it points to,
// then the records that point to it, grouped by their Table, counted and by name. It reads through the page's
// PlatformCalls (platform.ts). Every count, name and row is the server's answer for the person looking: a record they
// may not read is in none of them, and nothing here filters or counts for itself.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DISPLAY_DEFAULTS, UNSEEN_ROW, choiceLabel, rowDisplayTitle } from 'shared'
import { activityPath } from './Comments'
import { formatValue, type DisplaySettings } from './display-values'
import { fmtCount } from './format'
import { NoneFold } from './GroupChip'
import { LinkChip } from './LinkChip'
import { LinkedPerson, namesAPerson } from './people'
import { linkRowsTable, tableLabel, titleListColumn, type ListColumnDef, type ListTableMeta } from './list-columns'
import { GROUP_ROWS, backlinkGroups, farSideCode, farSides, forwardLinks, groupFacts, groupRowFields, type BacklinkGroup, type Connection, type FarSide, type ForwardLink } from './linked-rows'
import { usePlatformRead } from './platform'
import { metaPath, rowsPath, usePlatformReads } from './platform-reads'
import { RecordLink } from './RecordLink'
import { recordPath, tableRecordsPath } from './Retirement'
import { generatedIds, groupOrder, shownCode, useRowNames, type RowName } from './row-names'

type Row = Record<string, unknown>
type Rows = { data: Row[]; total: number }

/** The most of one group's records shown in place: what one read of a list returns. */
const ALL_ROWS = 500

/** Where a record's links are read, counted for the person asking. */
const connectionsPath = (table: string, row: string) => `${recordPath(table, row)}:connections`

/** Answers this person was since refused. The store keeps a read's last answer beside its last error, so a refusal is
 *  remembered here: a later failure must not bring the answer back. */
const refusedAnswers = new WeakSet<object>()

/** What a read has to draw. One that fails for a moment keeps its last answer. One refused loses it, and any answer
 *  the server gives that is not "try again" is a refusal: signed out, not permitted, gone, or a column now hidden. */
function held<T extends object>({ data, error }: { data: T | undefined; error: Error | undefined }): { data: T | undefined; lost: boolean } {
  const status = (error as { status?: number } | undefined)?.status ?? 0
  if (data && status >= 400 && status < 500 && status !== 408 && status !== 429) refusedAnswers.add(data)
  const kept = data && !refusedAnswers.has(data) ? data : undefined
  return { data: kept, lost: Boolean(error) && !kept }
}

/** Opens a linked record without leaving the page, where the page can (the Admin's pane). */
export type OpenLinked = (table: string, row: string) => void

/** What a page adds to one group: beside "No rows", and under its rows in place of opening the rest here. */
export interface GroupExtras { empty?: ReactNode; below?: ReactNode }

/**
 * The records linked to one record. Name its Table and the record; a record that nothing can point to, and that points
 * to nothing, draws nothing.
 *
 * - `onOpen` opens a linked record on the page itself; without it each link goes where this page opens records
 *   (RecordPagesProvider).
 * - `extras` is for a page with lists of its own to lead to (the Admin's): what it adds to each group. Without it the
 *   rest of a long group opens in place.
 * - `translate` turns a choice's words into the reader's language.
 */
export function LinkedRecords({ table, row, onOpen, extras, translate }: {
  table: string
  row: string
  onOpen?: OpenLinked
  extras?: (group: BacklinkGroup, shown: { total: number; rows: number }) => GroupExtras
  translate?: (text: string) => string
}) {
  // The record's history path is what a page tells when the record itself changed (useRecordChanged).
  const topics = [activityPath(table, row)]
  const record = held(usePlatformRead<Row>(recordPath(table, row), { topics, live: { table, row } }))
  const meta = held(usePlatformRead<ListTableMeta>(metaPath(table)))
  const answer = held(usePlatformRead<{ connections: Connection[] }>(connectionsPath(table, row), { topics, live: { table, row } }))
  const { groups, ready } = useGroups(answer.data?.connections)
  const [showEmpty, setShowEmpty] = useState(false)

  if (record.lost || meta.lost) return <p role="alert" className="text-sm text-negative">What is linked to this record could not be read.</p>
  if (!record.data || !meta.data) return <p className="text-sm text-ink-subtle">Loading…</p>
  const links = forwardLinks(meta.data, record.data)
  if (!links.length && ready && !groups.length) return null
  const full = groups.filter((g) => g.count > 0)
  const empty = groups.filter((g) => g.count === 0)
  return (
    <section aria-label="Linked Records" data-testid="connections-list" className="flex min-w-0 flex-col gap-4">
      <h2 className="text-sm font-medium text-ink-muted">Linked Records</h2>
      <PointsTo links={links} onOpen={onOpen} />
      {answer.lost ? <p role="alert" className="text-sm text-negative">What points at this record could not be read.</p>
        : !ready && <p className="text-sm text-ink-subtle">Loading…</p>}
      {(showEmpty ? [...full, ...empty] : full).map((group) => (
        <Group key={group.key} table={table} row={row} group={group} own={links} onOpen={onOpen} extras={extras} translate={translate} />
      ))}
      {/* Said only once the counts are in, never while they load. */}
      {ready && !full.length && !showEmpty && <p><NothingPointsAt kind={tableLabel(table, meta.data)} /></p>}
      {empty.length > 0 && <span className="self-start"><NoneFold count={empty.length} open={showEmpty} onToggle={() => setShowEmpty((was) => !was)} /></span>}
      {/* The first record of a kind shows as it is linked. Rows only the platform writes (its logs) change too often. */}
      {empty.map((g) => <Awaited key={g.key} path={connectionsPath(table, row)} from={g.connection.table} live={!g.connection.system_written} />)}
    </section>
  )
}

/** Has the counts read again when a Table with none linked gets a record: draws nothing, and shares the panel's read. */
function Awaited({ path, from, live }: { path: string; from: string; live: boolean }) {
  usePlatformRead(path, { topics: [tableRecordsPath(from)], live: live ? { table: from } : undefined })
  return null
}

/** #1349 (board 4b): said once the counts are in and nothing with rows points at the record. */
export function NothingPointsAt({ kind }: { kind: string }) {
  return <span className="text-[13.5px] text-ink-muted">Nothing points at this {kind.toLowerCase()} yet.</span>
}

/** The groups that point at a record, named as people read them. `ready` once every name is in, so none is ever drawn
 *  by its internal name. */
function useGroups(connections: Connection[] | undefined): { groups: BacklinkGroup[]; ready: boolean } {
  const all = connections ?? []
  // Two links from one Table are told apart by the link's own label, which is in the Table (or sub-table) holding it.
  // A sub-table's description is asked for only then: not everyone who reads its owner may read it by itself.
  const twice = all.filter((c) => c.via && all.some((d) => d !== c && d.table === c.table)).map((c) => c.via!)
  const tables = [...new Set([...all.map((c) => c.table), ...twice])]
  const metas = usePlatformReads<ListTableMeta>(tables.map(metaPath))
  const metaOf = (t: string) => metas[tables.indexOf(t)]?.data
  const ready = Boolean(connections) && metas.every((m) => m.data || m.error)
  return {
    ready,
    groups: !ready ? [] : backlinkGroups(all, (c) => metaOf(c.via ?? c.table)?.columns.find((x) => x.column_name === c.column)?.label ?? c.column, (t) => tableLabel(t, metaOf(t))),
  }
}

/** The records this one points to, each beside the name of its link. */
function PointsTo({ links, onOpen }: { links: ForwardLink[]; onOpen?: OpenLinked }) {
  const names = useRowNames(links)
  return links.map((link, i) => (
    <span key={link.column} className="flex min-w-0 items-center justify-between gap-2 text-sm">
      <span className="shrink-0 text-ink-muted">{link.label}</span>
      {namesAPerson(link.table, link.row_id) ? <LinkedPerson rowId={link.row_id} onNavigate={onOpen ? () => onOpen(link.table, link.row_id) : undefined} />
        : names[i]!.state === 'unreadable' ? <LinkChip label="" unreadable />
        : <Named table={link.table} row={link.row_id} name={names[i]!} onOpen={onOpen} />}
    </span>
  ))
}

/** One group: its name and count, its first rows, then the rest. */
function Group({ table, row, group, own, onOpen, extras, translate }: {
  table: string; row: string; group: BacklinkGroup; own: ForwardLink[]
  onOpen?: OpenLinked; extras?: (group: BacklinkGroup, shown: { total: number; rows: number }) => GroupExtras; translate?: (text: string) => string
}) {
  const { connection } = group
  const [all, setAll] = useState(false)
  const described = held(usePlatformRead<ListTableMeta>(metaPath(connection.table)))
  const meta = described.data
  const path = (limit: number) => meta ? rowsPath(connection.table, {
    filters: connection.filters, fields: groupRowFields(meta), order_by: groupOrder(meta), limit_page_length: limit,
  }) : null
  const live = { topics: [tableRecordsPath(connection.table)], live: { table: connection.table } }
  const first = held(usePlatformRead<Rows>(path(GROUP_ROWS), live))
  const restRead = usePlatformRead<Rows>(all ? path(ALL_ROWS) : null, live)
  const rest = held(restRead)
  const error = first.lost || described.lost
  const rows = error ? undefined : rest.data ?? first.data
  const total = rows?.total ?? group.count
  const more = error ? undefined : extras?.(group, { total, rows: rows?.data.length ?? 0 })
  const shown = rows?.data.length ?? 0
  // The button goes once the rest is in: whoever pressed it goes on from the first record it brought, not from the top.
  const list = useRef<HTMLUListElement>(null)
  const pressed = useRef(false)
  const opened = Boolean(rest.data)
  useEffect(() => {
    if (!opened || !pressed.current) return
    pressed.current = false
    // Its line, where its name is still on its way or not the reader's to see.
    const line = list.current?.children[GROUP_ROWS] as HTMLElement | undefined
    if (document.activeElement === document.body) (line?.querySelector('a') ?? line)?.focus()
  }, [opened])
  // It failed: only pressing again asks for the place to move.
  useEffect(() => { if (rest.lost) pressed.current = false }, [rest.lost])
  const showAll = () => {
    pressed.current = true
    if (!all) setAll(true)
    else if (!restRead.loading) void restRead.refresh()
  }
  return (
    <section aria-label={group.label} data-testid="linked-rows-group" className="flex min-w-0 flex-col gap-3">
      <h3 className={total ? 'text-[15px] font-semibold text-ink' : 'text-[15px] font-semibold text-ink-muted'} data-empty={total ? undefined : 'true'}>
        {group.label}{!error && <span className="font-normal text-ink-muted"> {fmtCount(total)}</span>}
      </h3>
      {error ? <p role="alert" className="text-sm text-negative">These records could not be read.</p>
        : !total ? <p className="flex items-center gap-3 text-sm text-ink-muted">No rows{more?.empty}</p>
        : !rows || !meta ? <p className="text-sm text-ink-subtle">Loading…</p>
        : <ul ref={list} className="flex min-w-0 flex-col gap-0.5">
          {rows.data.map((r) => (
            <LinkedRowLine key={String(r.row_id)} meta={meta} row={r} onOpen={onOpen} translate={translate}
              // A group linked through a sub-table has no column of its own pointing back.
              far={farSides(meta, r, { backLink: connection.via ? undefined : connection.column, record: { table, row_id: row }, own })} />
          ))}
        </ul>}
      {more?.below ?? (rows && total > shown && (all && rest.data
        ? <p className="px-2 text-xs text-ink-muted">and {fmtCount(total - shown)} more</p>
        : <>
          {rest.lost && <p role="alert" className="px-2 text-sm text-negative">The rest could not be read.</p>}
          <button type="button" onClick={showAll} aria-disabled={all && restRead.loading}
            className="self-start px-2 text-sm font-medium text-action underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus">Show all {fmtCount(total)}</button>
        </>))}
    </section>
  )
}

/** One linked record as a line of a list: what it points to by name where its rows only link others (an assignment
 *  reads as its employee), else its own name; its dates, choices and yes/no answers small beneath. `far` is
 *  `farSides(…)` of the row. Drawn as an `li`. */
export function LinkedRowLine<C extends ListColumnDef>({ meta, row, far, onOpen, translate }: {
  meta: ListTableMeta<C>; row: Row; far: FarSide[]; onOpen?: OpenLinked; translate?: (text: string) => string
}) {
  const settings = usePlatformRead<DisplaySettings>('/api/settings').data ?? DISPLAY_DEFAULTS
  const names = useRowNames(far)
  const rowId = String(row.row_id)
  const title = useOwnTitle(meta, row, rowId)
  const facts = groupFacts(meta, row)
  return (
    <li tabIndex={-1} className="flex min-w-0 flex-col rounded-control px-2 py-1.5 text-[13px] hover:bg-subtle" data-testid="linked-row">
      {far.length === 0 ? <Named table={meta.name} row={rowId} name={title === undefined ? { state: 'loading' } : { state: 'read', title, code: shownCode(meta, rowId, title) }} onOpen={onOpen} />
        // One far side with its own code (an employee's 2001), never a composed key. Two: each name its own link,
        // "Sarees › Silk sarees", with no codes.
        : <span className="min-w-0">{far.map((side, i) => {
          const name = names[i]!
          const code = far.length === 1 && name.state === 'read' ? farSideCode(name.title, name.code) : undefined
          return <span key={side.column}>
            {i > 0 && <span className="text-ink-muted"> › </span>}
            <Named table={side.table} row={side.row_id} name={name.state === 'read' ? { ...name, code } : name} onOpen={onOpen} />
          </span>
        })}</span>}
      {facts.length > 0 && (
        <span className="text-xs text-ink-muted" data-testid="linked-row-facts">
          {facts.map((c, i) => <span key={c.column_name}>{i > 0 && ' · '}{factWords(c, row[c.column_name], settings, translate)}</span>)}
        </span>
      )}
    </li>
  )
}

/** A record's own name, never an id one of its links holds. One titled by a link (a posting by its person) has the
 *  linked record's name; where this person may not read that record, or the title itself, the name comes from the
 *  row's other values, or says what kind of record it is. */
function useOwnTitle(meta: ListTableMeta, row: Row, rowId: string): string | undefined {
  const by = titleListColumn(meta)
  const to = by?.column_type === 'Reference' ? linkRowsTable(by) : null
  const [name] = useRowNames(by && to && row[by.column_name] ? [{ table: to, row_id: String(row[by.column_name]) }] : [])
  if (name?.state === 'loading') return undefined
  if (name?.state === 'read') return name.title
  const words = { ...meta, title_column: by?.column_type === 'Reference' ? null : meta.title_column, columns: meta.columns.filter((c) => c.column_type !== 'Reference') }
  // A code people use tells untitled records apart; a titled one's code follows its name anyway (`shownCode`).
  const titled = meta.title_column && meta.title_column !== 'row_id'
  const own = rowDisplayTitle(words, row, titled || (!meta.data_source && generatedIds(meta.id_pattern)) ? '' : rowId)
  // With no words of its own it reads by its kind: the label people know, not the Table's name.
  return own === meta.name || own.startsWith(`${meta.name} · `) ? tableLabel(meta.name, meta) + own.slice(meta.name.length) : own
}

/** The name alone is the link; the code people use follows it, muted, as in a list ("Lakeside · LKS"). A record this
 *  person may not read is plain words, without its id. */
function Named({ table, row, name, onOpen }: { table: string; row: string; name: RowName; onOpen?: OpenLinked }) {
  if (name.state === 'loading') return <span className="text-ink-subtle">…</span>
  if (name.state === 'unreadable') return <span className="text-ink">{UNSEEN_ROW}</span>
  return (
    <span className="min-w-0">
      <RecordLink table={table} rowId={row} name={name.title} onNavigate={onOpen ? () => onOpen(table, row) : undefined} />
      {name.code && <>{' '}<span className="text-ink-muted">· {name.code}</span></>}
    </span>
  )
}

function factWords(c: ListColumnDef, value: unknown, settings: DisplaySettings, translate?: (text: string) => string): string {
  if (c.column_type === 'Check') return `${c.label ?? c.column_name} ${value === true || value === 1 || value === '1' || value === 'true' ? '✓' : '✗'}`
  if (c.column_type === 'Choice') return choiceLabel(String(value), c.choice_labels, translate)
  return formatValue(c.column_type, value, settings) || String(value)
}
