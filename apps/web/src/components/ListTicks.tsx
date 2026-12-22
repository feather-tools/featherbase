import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { choiceLabel, rowDisplayTitle } from 'shared'
import { ChevronDown, Notice, RecordLink, RoundTick, tagClasses } from '@featherbase/ui-kit'
import { ApiError, api, type ListResult } from '../lib/api'
import { isPickColumn, isTickColumn, type ListColumn } from '../lib/list-view-columns'
import type { TableMeta } from '../lib/meta'
import { usePrincipalLabels } from '../lib/people'
import { useI18n } from '../lib/i18n'
import { Indicator } from './Indicator'

// tick-in-list (#1623: every yes/no column): a yes/no column is ticked straight
// from the list. ListView asks for `fields` and `columns`, and wraps its rows
// in ListTicksContext; ListCell draws a TickCell; everything between a click
// and the saved row happens here. choice-in-list: a choice column takes the
// same path, picked from a ChoiceCell instead of ticked.

type Row = Record<string, unknown>
/** What a cell of the list saves: yes/no from a tick, a choice or nothing from a choice cell. */
type CellValue = boolean | string | null

interface ListTicks {
  title: (row: Row) => string
  /** What the cell shows: the change being saved, else the row's own value (never set reads as no). */
  isOn: (row: Row, column: string) => boolean
  /** A choice cell's value: the one being saved, else the row's own. */
  valueOf: (row: Row, column: string) => unknown
  mayChange: (row: Row, column: string) => boolean
  isSaving: (row: Row) => boolean
  change: (row: Row, column: ListColumn, value: CellValue) => void
}

export const ListTicksContext = createContext<ListTicks | null>(null)

/** What the list's request adds so its ticks can be drawn and saved: nothing where no column is ticked. */
export function tickRequest(meta: TableMeta | undefined, columns: ListColumn[]): { fields: string[]; columns: string[] } {
  // The leading column is the link to the row, never a tick.
  const ticked = columns.slice(1).filter((c) => isTickColumn(c) || isPickColumn(c)).map((c) => c.column_name)
  // A save carries the version on screen, so a change made since is refused rather than overwritten. A connected
  // Table has one only when its source keeps a modified time.
  const versioned = ticked.length > 0 && !(meta?.data_source && !meta.external_modified)
  return { fields: versioned ? ['updated_at'] : [], columns: ticked }
}

interface Refused { row: string; title: string; column: string; why: string }

export function useListTicks({ table, meta, writable, reasonOf, resetOn }: {
  table: string
  meta: TableMeta | undefined
  writable: ListResult['writable']
  /** A refusal in the list's own words, each refused column by its label. */
  reasonOf: (err: ApiError) => string
  /** The page of rows shown: a refusal is about it, and goes with it. */
  resetOn: string
}): { ticks: ListTicks; refused: Refused | null } {
  const queryClient = useQueryClient()
  // One save at a time for a row: each one carries the version the last one made.
  const [saving, setSaving] = useState<ReadonlyMap<string, { column: string; value: CellValue }>>(new Map())
  const busy = useRef(new Set<string>())
  const [refused, setRefused] = useState<Refused | null>(null)
  useEffect(() => setRefused(null), [resetOn])

  const id = (row: Row) => String(row.row_id)
  const title = (row: Row) => (meta ? rowDisplayTitle(meta, row, id(row)) : id(row))

  async function change(row: Row, column: ListColumn, value: CellValue) {
    const rowId = id(row)
    if (busy.current.has(rowId)) return
    busy.current.add(rowId)
    setSaving((s) => new Map(s).set(rowId, { column: column.column_name, value }))
    setRefused(null)
    try {
      const saved = await api.patch<Row>(`/api/table/${encodeURIComponent(table)}/${encodeURIComponent(rowId)}`, {
        [column.column_name]: value,
        ...('updated_at' in row ? { updated_at: row.updated_at } : {}),
      })
      // The next click saves against the version this one made, without waiting for the list to load again.
      const now = Object.fromEntries([column.column_name, 'updated_at'].filter((k) => k in row && k in saved).map((k) => [k, saved[k]]))
      queryClient.setQueriesData<ListResult<Row>>({ queryKey: ['list', table] }, (list) =>
        list && { ...list, data: list.data.map((r) => (id(r) === rowId ? { ...r, ...now } : r)) })
    } catch (err) {
      const clash = err instanceof ApiError && err.status === 409 && err.message.includes('modified after')
      setRefused({
        row: rowId, title: title(row), column: column.label,
        why: clash ? 'someone else changed it first. The list now shows their change.'
          : err instanceof ApiError ? reasonOf(err) : 'the server could not be reached.',
      })
    } finally {
      busy.current.delete(rowId)
      setSaving((s) => { const next = new Map(s); next.delete(rowId); return next })
      void queryClient.invalidateQueries({ queryKey: ['list', table] })
    }
  }

  return {
    refused,
    ticks: {
      title,
      isOn: (row, column) => { const s = saving.get(id(row)); return s?.column === column ? s.value === true : row[column] === true },
      valueOf: (row, column) => { const s = saving.get(id(row)); return s?.column === column ? s.value : row[column] },
      mayChange: (row, column) => writable?.[column]?.includes(id(row)) ?? false,
      isSaving: (row) => saving.has(id(row)),
      change: (row, column, value) => void change(row, column, value),
    },
  }
}

/** Why the last tick did not hold, above the rows until the next one. */
export function TickRefused({ table, refused }: { table: string; refused: Refused | null }) {
  const shownTitle = usePrincipalLabels([refused?.title ?? ''])
  if (!refused) return null
  return (
    <div data-testid="tick-refused" className="mb-3">
      <Notice tone="negative">
        “{refused.column}” was not saved on <RecordLink table={table} rowId={refused.row} name={shownTitle(refused.title)} />: {refused.why}
      </Notice>
    </div>
  )
}

/** One row's tick. Greyed where the person may not change that cell, or where nothing around it can save. */
export function TickCell({ row, column }: { row: Row; column: ListColumn }) {
  const ticks = useContext(ListTicksContext)
  const title = ticks?.title(row) ?? String(row.row_id)
  const shownTitle = usePrincipalLabels([title])
  return (
    <RoundTick
      testid={`tick-${column.column_name}`}
      label={`${column.label}: ${shownTitle(title)}`}
      checked={ticks ? ticks.isOn(row, column.column_name) : row[column.column_name] === true}
      disabled={!ticks?.mayChange(row, column.column_name)}
      saving={ticks?.isSaving(row) ?? false}
      onChange={(on) => ticks?.change(row, column, on)}
    />
  )
}

/**
 * choice-in-list: one row's choice, picked from the column's own choices and saved at once. Where the person may not
 * change that cell, or nothing around it can save, it is `plain`: the value as the list draws it anyway.
 */
export function ChoiceCell({ row, column, plain }: { row: Row; column: ListColumn; plain: ReactNode }) {
  const ticks = useContext(ListTicksContext)
  const { t } = useI18n()
  const title = ticks?.title(row) ?? String(row.row_id)
  const shownTitle = usePrincipalLabels([title])
  if (!ticks?.mayChange(row, column.column_name)) return <>{plain}</>
  const raw = ticks.valueOf(row, column.column_name)
  const value = raw == null ? '' : String(raw)
  const choices = (column.choices ?? '').split('\n').filter(Boolean)
  // A value no longer among the choices still shows; blank is offered unless the column is required.
  const offered = [...(value && !choices.includes(value) ? [value] : []), ...choices]
  const saving = ticks.isSaving(row)
  const chevron = <ChevronDown aria-hidden size={13} strokeWidth={2.25} className="-mr-0.5 shrink-0 opacity-70" />
  return (
    // The chip the list draws for this value, with a chevron; the select lies over it, clear, so a click on the chip
    // opens the browser's own list. The chip follows what is on screen: grey while it saves, then the new colour.
    <span className="relative inline-flex max-w-full rounded-full align-middle has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-offset-1 has-[select:focus-visible]:outline-focus">
      {/* The face reads as the plain cell does, under the same test id; the options stay in the select. */}
      <span className="contents" data-testid={`cell-${column.column_name}`}>
        {value ? (
          <Indicator value={value} label={choiceLabel(value, column.choice_labels, t)} hue={saving ? 'grey' : undefined}
            after={<>{saving && <span className="font-normal">· Saving…</span>}{chevron}</>} />
        ) : (
          <span className={tagClasses('gap-1 rounded-full')} data-chip="none">{saving && 'Saving…'}{chevron}</span>
        )}
      </span>
      {!value && !saving && <span className="sr-only">None</span>}
    <select
      aria-label={`${column.label} of ${shownTitle(title)}`}
      aria-busy={ticks.isSaving(row) || undefined}
      data-testid={`pick-${column.column_name}`}
      value={value}
      onChange={(e) => { if (!ticks.isSaving(row)) ticks.change(row, column, e.target.value === '' ? null : e.target.value) }}
      // A closed select changes its value at each arrow key in some browsers, which here would save at each press:
      // the arrows open its list instead, and only a pick saves.
      onKeyDown={(e) => {
        if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.altKey) return
        const select = e.currentTarget
        if (typeof select.showPicker !== 'function') return
        e.preventDefault()
        try { select.showPicker() } catch { /* no picker without a person's gesture */ }
      }}
      className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full opacity-0"
    >
      {(!column.reqd || value === '') && <option value="" />}
      {offered.map((o) => <option key={o} value={o}>{choiceLabel(o, column.choice_labels, t)}</option>)}
    </select>
    </span>
  )
}
