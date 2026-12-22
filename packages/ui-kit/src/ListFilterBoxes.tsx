// The list's own filter boxes (#1242, #1289): Search by the title, and a box for each of up to four of the list's
// Choice and text-like columns. #1665: the UI kit's, so the Admin's list and the list a package's page places narrow
// the same way. Each box reads and writes the same filter list the list keeps (in the page's address), so a box and
// a chip never show one filter twice.
import { useState, type ReactNode } from 'react'
import { choiceLabel, type ListFilter as Filter } from 'shared'
import { inputClasses, SearchInput } from './Field'
import { NO_COLUMN_TYPES, type ListColumnDef, type ListTableMeta } from './list-columns'

// #1016, #1019: a "Name" box reads as a login to a password manager, which then
// adds its icon to it, knocks it out of line and opens its own list over the
// picker's. Browsers read autocomplete; the rest are 1Password's, LastPass's,
// Bitwarden's and Dashlane's own marks.
export const NOT_A_LOGIN = {
  autoComplete: 'off',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
}

// Standard filters (adopted from PR 2's Admin screen): typed per-column
// inputs for the list's visible columns — Choices become dropdowns, text-ish
// columns match with contains. They read and write the same URL-driven filter
// list the advanced FilterBar manages, so chips stay in sync.
const STANDARD_TEXT_TYPES = new Set(['Data', 'Reference', 'Email', 'Small Text'])
// #1017: one width for every kind of box, so a long Choice can't stretch its own
// and four of them share a line with the list's other controls.
const FILTER_BOX = 'flex w-32 flex-col gap-0.5'
const FILTER_LABEL = 'truncate text-xs font-semibold text-ink-subtle'

/** A link box: picks one row of the column's Table by its name. The Admin's picker fills it; where none is given, a
 *  link column has no box. */
export type LinkFilterBox = (box: { field: ListColumnDef; value: string; onChange: (value: unknown) => void; className: string; testId: string }) => ReactNode

const TEXT_TYPES = new Set(['Data', 'Text', 'Small Text', 'Long Text'])

/** The column a list's Search looks in: the Table's title column when it holds
 *  text, else its first text column; none when it has no text to search. A
 *  title that is a link (a Reference) holds an id, not the name people read,
 *  so Search never looks there (Codex review, round 12). */
export function searchColumn(meta: ListTableMeta): string | undefined {
  const title = meta.title_column ? meta.columns.find((c) => c.column_name === meta.title_column) : undefined
  if (title && TEXT_TYPES.has(title.column_type)) return title.column_name
  return meta.columns.find((c) => TEXT_TYPES.has(c.column_type) && !NO_COLUMN_TYPES.has(c.column_type) && !c.hidden)?.column_name
}

const SEARCH_OP = 'like'
const unwrap = (value: unknown) => (typeof value === 'string' ? value.replace(/^%|%$/g, '') : '')

/**
 * #1242 (admin-lists 3): Search a list by its title. Enter puts it on as an
 * ordinary filter (a chip), so it is remembered (#1228), shared in the address
 * and cleared like any other; an empty search takes it off.
 */
export function ListSearch({ meta, filters, onChange, label }: {
  meta: ListTableMeta
  filters: Filter[]
  onChange: (filters: Filter[]) => void
  label: string
}) {
  const column = searchColumn(meta)
  const on = column ? filters.find((f) => f[0] === column && f[1] === SEARCH_OP) : undefined
  const active = unwrap(on?.[2])
  const [text, setText] = useState(active)
  // Codex review, round 9: when the search on the list changes from elsewhere (a
  // saved view, Back, Clear filters), the box shows it; typing in between is kept.
  const [shown, setShown] = useState(active)
  if (active !== shown) {
    setShown(active)
    setText(active)
  }
  if (!column) return null
  return (
    <form
      role="search"
      aria-label={`Search ${label}`}
      onSubmit={(e) => {
        e.preventDefault()
        const rest = filters.filter((f) => !(f[0] === column && f[1] === SEARCH_OP))
        const words = text.trim()
        onChange(words ? [...rest, [column, SEARCH_OP, `%${words}%`]] : rest)
      }}
    >
      <span className="relative block">
        <SearchInput
          aria-label={`Search ${label}`}
          placeholder={`Search ${label}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          data-testid="list-search"
          {...NOT_A_LOGIN}
          className={active ? 'w-44 pr-9 [&::-webkit-search-cancel-button]:hidden' : 'w-44'}
        />
        {active && (
          <BoxClear name="search" testId="list-search-clear" onClear={() => {
            setText('')
            onChange(filters.filter((f) => !(f[0] === column && f[1] === SEARCH_OP)))
          }} />
        )}
      </span>
    </form>
  )
}

/** The list's field boxes (up to four of its visible Choice and text-like columns). The column Search looks in
 *  has none: the search box is its box (#1289: no filter shown twice). */
function standardColumns<C extends ListColumnDef>(meta: ListTableMeta<C>) {
  const search = searchColumn(meta)
  return meta.columns
    .filter((f) => f.in_list_view && !f.hidden && f.column_name !== search && (f.column_type === 'Choice' || STANDARD_TEXT_TYPES.has(f.column_type)))
    .slice(0, 4)
}

/** #1289: whether the list draws field boxes, whose labels sit above their controls (the view tools line up with the controls). */
export const hasFieldBoxes = (meta: ListTableMeta) => standardColumns(meta).length > 0

const CONTAINS = /^%[^%]*%$/
const scalar = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && String(v) !== ''

/**
 * #1289: which of the list's filters a visible box already shows (the search box, or a field box), by index.
 * A box shows only the first filter it can show exactly; any other filter, and every filter added with Add
 * filter on a column with no box, is a chip. So no filter is shown twice.
 */
export function heldByBoxes(meta: ListTableMeta, filters: Filter[], { linkBoxes = true }: {
  /** Whether the list draws a link column's box (StandardFilters given a linkBox); without one, no box holds it. */
  linkBoxes?: boolean
} = {}): Set<number> {
  const held = new Set<number>()
  const take = (match: (f: Filter) => boolean) => {
    const i = filters.findIndex((f, j) => !held.has(j) && match(f))
    if (i >= 0) held.add(i)
  }
  const search = searchColumn(meta)
  if (search) take(([c, op, v]) => c === search && op === SEARCH_OP && typeof v === 'string' && CONTAINS.test(v))
  for (const f of standardColumns(meta)) {
    const link = f.column_type === 'Reference' && Boolean(f.reference_table)
    if (link && !linkBoxes) continue
    if (link || f.column_type === 'Choice')
      take(([c, op, v]) => c === f.column_name && op === '=' && scalar(v))
    else take(([c, op, v]) => c === f.column_name && op === 'like' && typeof v === 'string' && CONTAINS.test(v))
  }
  return held
}

/** #1289: a filled box's own ✕, which takes its filter off. */
function BoxClear({ name, onClear, testId, beforeArrow = false }: { name: string; onClear: () => void; testId: string
  /** A select draws its own arrow at the right: the ✕ sits just left of it, never on it. */
  beforeArrow?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label={`Clear the ${name} filter`}
      data-testid={testId}
      className={`absolute bottom-0 flex h-control items-center ${beforeArrow ? 'right-7' : 'right-1'}`}
    >
      <span aria-hidden className="grid size-6 place-items-center rounded-full text-xs text-action hover:bg-action/15">✕</span>
    </button>
  )
}

export function StandardFilters({
  meta,
  filters,
  onChange,
  linkBox,
  translate,
}: {
  meta: ListTableMeta
  filters: Filter[]
  onChange: (filters: Filter[]) => void
  /** The picker a link column's box draws; without one, a link column has no box. */
  linkBox?: LinkFilterBox
  /** The person's language for a choice's words (the Admin's catalogue); English without it. */
  translate?: (text: string) => string
}) {
  const t = translate
  const columns = standardColumns(meta).filter((f) => !(f.column_type === 'Reference' && f.reference_table) || linkBox)
  // Drafts for the text inputs (applied on Enter/blur); choices apply at once.
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  if (!columns.length) return null

  function current(columnName: string, op: string): string {
    const hit = filters.find((f) => f[0] === columnName && f[1] === op)
    if (!hit) return ''
    const v = String(hit[2] ?? '')
    return op === 'like' ? v.replace(/^%|%$/g, '') : v
  }

  function apply(columnName: string, op: string, value: string) {
    const rest = filters.filter((f) => f[0] !== columnName)
    onChange(value ? [...rest, [columnName, op, op === 'like' ? `%${value}%` : value]] : rest)
  }

  function clear(columnName: string, op: string) {
    setDrafts(({ [columnName]: _, ...d }) => d)
    apply(columnName, op, '')
  }

  /** One box: its label over its control, and its ✕ when it holds a filter (outside the label, so the
   *  control's name stays the column's). */
  const box = (f: ListColumnDef, op: string, control: ReactNode) => (
    <div key={f.column_name} className={`relative ${FILTER_BOX}`}>
      <label className="contents">
        <span className={FILTER_LABEL} title={f.label ?? f.column_name}>
          {f.label ?? f.column_name}
        </span>
        {control}
      </label>
      {current(f.column_name, op) && (
        <BoxClear name={f.label ?? f.column_name} onClear={() => clear(f.column_name, op)} testId={`std-filter-clear-${f.column_name}`}
          beforeArrow={f.column_type === 'Choice'} />
      )}
    </div>
  )
  const roomForClear = (op: string, f: ListColumnDef, rest = '') => (current(f.column_name, op) ? `pr-9 ${rest}` : rest)

  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="standard-filters">
      {columns.map((f) =>
        f.column_type === 'Reference' && f.reference_table ? (
          // #793: a link filters by picking a row by its name, not by typing its id.
          box(f, '=', (
            <span className="flex items-center [&>div]:min-w-0 [&>div]:flex-1">
              {linkBox?.({
                field: f,
                value: current(f.column_name, '='),
                onChange: (v) => apply(f.column_name, '=', String(v ?? '')),
                className: inputClasses(roomForClear('=', f, 'text-ellipsis')),
                testId: `std-filter-${f.column_name}`,
              })}
            </span>
          ))
        ) : f.column_type === 'Choice' ? (
          box(f, '=', (
            <select
              value={current(f.column_name, '=')}
              onChange={(e) => apply(f.column_name, '=', e.target.value)}
              data-testid={`std-filter-${f.column_name}`}
              className={inputClasses(current(f.column_name, '=') ? 'pr-14' : undefined)}
            >
              <option value="">All</option>
              {(f.choices ?? '')
                .split('\n')
                .filter(Boolean)
                .map((o) => (
                  <option key={o} value={o}>
                    {choiceLabel(o, f.choice_labels, t)}
                  </option>
                ))}
            </select>
          ))
        ) : (
          box(f, 'like', (
            <input
              value={drafts[f.column_name] ?? current(f.column_name, 'like')}
              onChange={(e) => setDrafts((d) => ({ ...d, [f.column_name]: e.target.value }))}
              onBlur={(e) => apply(f.column_name, 'like', e.target.value.trim())}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  apply(f.column_name, 'like', (e.target as HTMLInputElement).value.trim())
                }
              }}
              placeholder={`Filter ${f.label ?? f.column_name}…`}
              data-testid={`std-filter-${f.column_name}`}
              className={inputClasses(roomForClear('like', f, 'text-ellipsis'))}
              {...NOT_A_LOGIN}
            />
          ))
        ),
      )}
    </div>
  )
}
