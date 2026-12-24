// Where each column of the file goes, and how its rows are matched with the rows already there: one part, used by the
// Admin's wizard and TableImport.
import { useId } from 'react'
import type { CoercedRow } from 'shared'
import { inputClasses, labelClasses } from '../Field'
import { KeySuggestions, UpsertPreview } from './PreviewFacts'

export interface MappableColumn {
  column_name: string
  label: string | null
  column_type: string
}

/** What a person decided about one file: its columns, by place, and the match. */
export interface ColumnChoice {
  /** Per file column: the Table's column it feeds, 'row_id', or null. */
  mapping: (string | null)[]
  /** Per file column: bring it at all? */
  include: boolean[]
  /** The match key; null adds every row. */
  key: string | null
  /** What an empty cell does to a matched row. */
  empty_cells: 'keep' | 'clear'
}

/** The columns a choice brings, each once. */
export const mappedColumns = ({ mapping, include }: Pick<ColumnChoice, 'mapping' | 'include'>): string[] =>
  [...new Set(mapping.filter((m, at): m is string => m !== null && include[at]))]

/** A key whose file column no longer comes is no key at all. */
const keptKey = (choice: ColumnChoice, next: Pick<ColumnChoice, 'mapping' | 'include'>) =>
  choice.key && mappedColumns(next).includes(choice.key) ? choice.key : null

/** `to`: what the Table is called above its columns. `refused`: why a header can go nowhere, when it can't. */
export function ColumnMatching({ i, to, headers, columns, choice, refused = () => null, onChange }: {
  i: number
  to: string
  headers: string[]
  columns: MappableColumn[]
  choice: ColumnChoice
  refused?: (header: string) => string | null
  onChange: (next: Partial<ColumnChoice>) => void
}) {
  return (
    <table className="w-full text-sm" data-testid={`iw-mapping-${i}`}>
      <thead className="bg-subtle text-xs text-ink-muted">
        <tr>
          <th className="px-2 py-1">Use</th>
          <th className="px-2 py-1">File column</th>
          <th className="px-2 py-1">→ {to} column</th>
        </tr>
      </thead>
      <tbody>
        {headers.map((h, hi) => {
          // #408: a header that is no longer a field of this Table is refused, with a pointer.
          const retired = refused(h)
          return (
          <tr
            key={hi}
            className={`border-t border-border ${choice.include[hi] && !retired ? '' : 'opacity-40'}`}
          >
            {/* Skipping is the checkbox, same as the new-Table
                grid — not a buried option inside the select. */}
            <td className="px-2 py-1">
              <label className="cursor-pointer">
                <input
                  type="checkbox"
                  aria-label={`Use ${h || 'the column with no name'}`}
                  checked={choice.include[hi] && !retired}
                  disabled={Boolean(retired)}
                  onChange={(e) => {
                    const include = choice.include.map((v, j) => (j === hi ? e.target.checked : v))
                    onChange({ include, key: keptKey(choice, { mapping: choice.mapping, include }) })
                  }}
                  data-testid={`iw-map-use-${i}-${hi}`}
                  data-rowfield="include"
                />
              </label>
            </td>
            <td className="px-2 py-1 text-ink">
              {h || <em>(blank)</em>}
              {retired && (
                <div className="text-xs text-caution" data-testid={`iw-retired-${i}-${hi}`}>
                  {retired}
                </div>
              )}
            </td>
            <td className="px-1 py-1">
              <select
                aria-label={`Column for ${h || 'the column with no name'}`}
                value={retired ? '' : (choice.mapping[hi] ?? '')}
                disabled={Boolean(retired)}
                onChange={(e) => {
                  const mapping = choice.mapping.map((m, j) => (j === hi ? e.target.value || null : m))
                  // Picking a column is intent — re-check the row.
                  const include = choice.include.map((v, j) => (j === hi ? Boolean(e.target.value) : v))
                  onChange({ mapping, include, key: keptKey(choice, { mapping, include }) })
                }}
                data-testid={`iw-map-${i}-${hi}`}
                className={inputClasses('w-auto min-h-0 px-2 py-1 text-sm')}
              >
                <option value="">— pick a column —</option>
                {/* UPS-R4: the Row ID is a first-class mapping
                    target — the file's own codes become the ids,
                    verbatim; the series continues for rows the
                    file leaves blank. */}
                <option value="row_id">Row ID</option>
                {/* Label AND real column name: labels preserve
                    however the source file spelled its headers,
                    so the snake_case identity disambiguates. */}
                {columns.filter((c) => !refused(c.column_name)).map((c) => (
                  <option key={c.column_name} value={c.column_name}>
                    {c.label && c.label !== c.column_name ? `${c.label} · ${c.column_name}` : c.column_name}{' '}
                    ({c.column_type})
                  </option>
                ))}
              </select>
            </td>
          </tr>
        )})}
      </tbody>
    </table>
  )
}

/** UPS-J1.2/J1.3: the match key — a real labelled, keyboard-reachable control in the mapping step. Default none:
 *  append-always stays the default; matching is opt-in per run. The empty-cells choice (UPS-R3) appears only once a
 *  key is set, defaulting to keep. `keys`: the mapped columns that may be matched on. `mustMatch`: the person may
 *  only change rows, so adding every row is no choice of theirs. */
export function MatchKey({ i, table, columns, keys, choice, rows, skipped, suggested, mustMatch = false, onChange }: {
  i: number
  table: string
  columns: MappableColumn[]
  keys: string[]
  choice: ColumnChoice
  rows: CoercedRow[]
  skipped: number
  suggested: { key: string; empty_cells: 'keep' | 'clear' } | null
  mustMatch?: boolean
  onChange: (next: Partial<ColumnChoice>) => void
}) {
  const id = useId()
  const column = (name: string) => columns.find((c) => c.column_name === name)
  const keyLabel = (name: string) => {
    if (name === 'row_id') return 'Row ID'
    const c = column(name)
    return c?.label && c.label !== c.column_name ? `${c.label} · ${c.column_name}` : name
  }
  // The suggestion speaks the column's friendly name — "Match on Zone Name, as last time" (UPS-J1.2), not the
  // select's disambiguated idiom.
  const friendly = (name: string) => (name === 'row_id' ? 'Row ID' : (column(name)?.label ?? name))
  return (
    <div className="mt-2 border-t border-border pt-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label htmlFor={`${id}-key`} className={labelClasses('m-0')}>
          Match key
        </label>
        <select
          id={`${id}-key`}
          value={choice.key ?? ''}
          onChange={(e) => onChange({ key: e.target.value || null })}
          data-testid={`iw-key-${i}`}
          className={inputClasses('w-auto min-h-0 px-2 py-1 text-sm')}
        >
          <option value="">{mustMatch ? '— pick a column —' : '— none: append every row —'}</option>
          {keys.map((name) => (
            <option key={name} value={name}>
              {keyLabel(name)}
            </option>
          ))}
        </select>
        {choice.key && (
          <span className="flex items-center gap-2 text-sm" data-testid={`iw-empty-cells-${i}`}>
            <span className={labelClasses('m-0')}>Empty cells</span>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name={`${id}-empty`}
                checked={choice.empty_cells === 'keep'}
                onChange={() => onChange({ empty_cells: 'keep' })}
                data-testid={`iw-empty-keep-${i}`}
              />
              keep existing values
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name={`${id}-empty`}
                checked={choice.empty_cells === 'clear'}
                onChange={() => onChange({ empty_cells: 'clear' })}
                data-testid={`iw-empty-clear-${i}`}
              />
              clear them
            </label>
          </span>
        )}
      </div>
      <KeySuggestions
        i={i}
        table={table}
        rows={rows}
        columns={keys}
        suggested={suggested}
        label={friendly}
        onAccept={(key, empty_cells) => onChange({ key, empty_cells })}
      />
      {choice.key && (
        <p className="mt-1 text-xs text-ink-muted">
          Matching on {friendly(choice.key)}, rather than appending every row.
        </p>
      )}
      {choice.key && (
        <UpsertPreview
          i={i}
          table={table}
          keyColumn={choice.key}
          emptyCells={choice.empty_cells}
          columns={mappedColumns(choice)}
          rows={rows}
          skipped={skipped}
        />
      )}
    </div>
  )
}
