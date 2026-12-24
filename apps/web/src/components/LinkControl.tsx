import { Link as RouterLink, useNavigate } from '@tanstack/react-router'
import { RecordPicker, pickerFor } from '@featherbase/ui-kit'
import { principalLabel, usePrincipalName } from '../lib/people'
import { useLinkTitle } from '../lib/relations'
import type { ColumnDef } from '../lib/meta'
import { useNavigation } from '../lib/navigation'

/** What a Table column of a link to a row of any Table offers: stored Tables
 *  only, and of those only the ones its row columns allow, when they list any. */
export function anyTableFilters(rows: ColumnDef[]): unknown[] {
  const lists = rows.map((row) => (row.choices ?? '').split('\n').map((name) => name.trim()).filter(Boolean))
  const allowed = lists.some((list) => !list.length) ? null : [...new Set(lists.flat())]
  return [['kind', '=', 'table'], ...(allowed ? [['row_id', 'in', allowed]] : [])]
}

// UI-006: the Admin's linked-row field. The picker is the UI kit's (#1670), the
// same one an app's page shows; the Admin adds its own ways to the chosen
// row (◎ shows it in the drill pane, ↗ opens its form, #910), "+ Create new",
// and the names and titles it already batches for the whole form.
export function LinkControl({
  field,
  value,
  onChange,
  className,
  common,
  forFilter = false,
  pickOnly = false,
  floating = false,
  extraFilters = [],
  anyTable = false,
}: {
  field: ColumnDef
  value: unknown
  onChange: (value: unknown) => void
  className: string
  common: Record<string, unknown>
  /** A list filter: it only picks existing rows, never creates one. */
  forFilter?: boolean
  /** #1273: only picks an existing row: no "+ Create new", typed text not kept, no ◎ ↗. */
  pickOnly?: boolean
  /** Inside a scrolling frame (a grid of nested rows): the list is placed
   *  over the page under the box, so the frame cannot cut it off. */
  floating?: boolean
  /** Filters every search carries besides the picker's own (#881). */
  extraFilters?: unknown[]
  /** A link to a row of any Table: a row of a Table the person can't read
   *  is shown as "<Table> (no access)", and is not a place to go (#881). */
  anyTable?: boolean
}) {
  const target = field.reference_table ?? ''
  // #1021: a link to a view picks among the view's rows, but its value is a
  // row of the base: it is named, shown and opened there, even once it has
  // left the view.
  const rowsTable = field.reference_base ?? target
  const people = Boolean(pickerFor(target).peopleSearch)
  // #1810: a field reads who the person is, as the list did (the kit asks). A list filter and a grid's narrow cell keep the
  // name alone, from the names the Admin batches.
  const nameOnly = people && (forFilter || floating)
  const principalName = usePrincipalName(nameOnly && value ? String(value) : null)
  // #910 D3: a row the viewer cannot read is named neutrally, never by its id.
  const linked = useLinkTitle(!people && value && target ? rowsTable : undefined, value ? String(value) : undefined)
  const nav = useNavigation()
  const navigate = useNavigate()
  return (
    <RecordPicker
      table={target}
      rowsTable={rowsTable}
      value={value}
      onChange={(picked) => onChange(picked)}
      name={field.column_name}
      label={field.label ?? field.column_name}
      placeholder={`Reference: ${target}`}
      className={className}
      inputProps={common}
      forFilter={forFilter}
      pickOnly={pickOnly}
      floating={floating}
      filters={extraFilters}
      anyTable={anyTable}
      valueLabel={nameOnly ? (value ? principalLabel(String(value), principalName, principalName === null) : null) : undefined}
      unseen={people ? undefined : linked.state === 'unreadable'}
      ends={<>
        {nav && (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault()
              nav.push({ ...nav.step, pane: { table: rowsTable, row: String(value) } })
            }}
            title="Show in the pane"
            data-testid={`link-pane-${field.column_name}`}
            className="rounded px-1 text-sm text-ink-subtle hover:text-action"
          >
            ◎
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(e) => {
            e.preventDefault()
            navigate({
              to: '/featherbase/admin/table/$table/row/$name',
              params: { table: rowsTable, name: String(value) },
              search: { prefill: undefined },
            })
          }}
          title="Open row page"
          data-testid={`link-open-${field.column_name}`}
          className="rounded px-1 text-sm text-ink-subtle hover:text-action"
        >
          ↗
        </button>
      </>}
      // A Table column of a link to any Table picks among Tables; it never makes one (#881).
      // A view holds no rows to create (#1021). A new tab keeps what was typed on this form (#1033).
      createNew={!extraFilters.length && !field.reference_base ? (
        <RouterLink
          to="/featherbase/admin/table/$table/new"
          params={{ table: target }}
          search={{ prefill: undefined }}
          target="_blank"
          rel="noopener"
          tabIndex={-1}
          className="block px-3 py-1.5 text-sm text-ink-muted hover:bg-subtle"
          data-testid="link-create-new"
        >
          + Create new {target}
        </RouterLink>
      ) : undefined}
    />
  )
}
