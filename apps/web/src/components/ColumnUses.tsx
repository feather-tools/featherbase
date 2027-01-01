// #2010: what uses a column, read before it is renamed, changed or removed. The server lists it as this person may see
// it (apps/server/src/column-uses.ts); it only shows, and the person decides.
import { useQuery } from '@tanstack/react-query'
import { LinkLine, LinkSection, RecordLink, ToneChip, fmtCount, touchLinkClasses } from '@featherbase/ui-kit'
import { api } from '../lib/api'

interface Use {
  kind: string
  name: string
  how: string
  record: { table: string; row_id: string } | null
  href: string | null
  after_rename: 'follows' | 'keeps' | 'refused'
  stops_removal?: true
  off?: true
}
interface Uses { rows: number | null; uses: Use[]; more: boolean; not_known: string }

// What someone must change by hand is read first.
const GROUPS = [
  ['refused', 'Stops a Rename', undefined],
  ['keeps', 'Keeps the Old Name', 'Change these by hand.'],
  ['follows', 'Follows a Rename', undefined],
] as const

const rowsWords = (rows: number) => (rows === 0 ? 'No row holds a value.' : rows === 1 ? '1 row holds a value.' : `${fmtCount(rows)} rows hold a value.`)

/** The uses under their headings. About a removal, what a rename would do is beside the point: only what stops it is apart. */
function grouped(uses: Use[], asking?: 'removal'): (readonly [heading: string, lines: Use[], note?: string])[] {
  if (asking !== 'removal')
    return GROUPS.map(([after, heading, note]) => [heading, uses.filter((use) => use.after_rename === after), note])
  const stops = uses.filter((use) => use.stops_removal)
  return [['Stops the Removal', stops, 'Change these first, or the column stays.'], [stops.length ? 'Also Used By' : 'Used By', uses.filter((use) => !use.stops_removal)]]
}

/** `asking="removal"`: shown in Remove Column's question. */
export function ColumnUses({ table, column, asking }: { table: string; column: string; asking?: 'removal' }) {
  const found = useQuery({
    // Under the Table's definition, so a change to a column here asks again.
    queryKey: ['meta', table, 'column-uses', column],
    queryFn: () => api.get<Uses>(`/api/table_def/${encodeURIComponent(table)}/columns/${encodeURIComponent(column)}/uses`),
  })
  if (found.isError) return <p className="text-sm text-negative" role="alert">Could not find what uses this column.</p>
  if (!found.data) return <p className="text-sm text-ink-muted">Finding what uses it…</p>
  const { rows, uses, more, not_known } = found.data
  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm text-ink" data-testid="column-uses">
      {rows !== null && <p data-testid="column-uses-rows">{rowsWords(rows)}</p>}
      {grouped(uses, asking).map(([heading, lines, note]) => lines.length > 0 && (
        <LinkSection key={heading} heading={heading} count={lines.length} testid="column-uses-group">
          {note && <li className="px-2 text-xs text-ink-muted">{note}</li>}
          {lines.map((use, i) => (
            <LinkLine key={i} note={`${use.kind}: ${use.how}`} side={use.off && <ToneChip testid="column-use-off">Off</ToneChip>}>
              <UseName use={use} />
            </LinkLine>
          ))}
        </LinkSection>
      ))}
      {uses.length === 0 && !more && <p>Nothing found that uses it.</p>}
      {more && <p data-testid="column-uses-more">Something you may not see also uses it.</p>}
      <p className="text-xs text-ink-muted">{not_known}</p>
    </div>
  )
}

function UseName({ use: { record, name, href } }: { use: Use }) {
  if (record) return <RecordLink table={record.table} rowId={record.row_id} name={name} canOpen={href !== null} href={href ?? undefined} />
  return href ? <a href={href} className={touchLinkClasses('text-action hover:underline')}>{name}</a> : <>{name}</>
}
