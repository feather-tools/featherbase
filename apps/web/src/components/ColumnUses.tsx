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
  off?: true
}
interface Uses { rows: number | null; uses: Use[]; more: boolean; not_known: string }

// What someone must change by hand is read first.
const GROUPS = [
  ['refused', 'Stops a Rename'],
  ['keeps', 'Keeps the Old Name'],
  ['follows', 'Follows a Rename'],
] as const

const rowsWords = (rows: number) => (rows === 0 ? 'No row holds a value.' : rows === 1 ? '1 row holds a value.' : `${fmtCount(rows)} rows hold a value.`)

/** `asking="removal"`: what a rename would do is beside the point, so the uses are one list. */
export function ColumnUses({ table, column, asking }: { table: string; column: string; asking?: 'removal' }) {
  const found = useQuery({
    // Under the Table's definition, so a change to a column here asks again.
    queryKey: ['meta', table, 'column-uses', column],
    queryFn: () => api.get<Uses>(`/api/table_def/${encodeURIComponent(table)}/columns/${encodeURIComponent(column)}/uses`),
  })
  if (found.isError) return <p className="text-sm text-negative" role="alert">Could not find what uses this column.</p>
  if (!found.data) return <p className="text-sm text-ink-muted">Finding what uses it…</p>
  const { rows, uses, more, not_known } = found.data
  const groups = asking === 'removal' ? [['Used By', uses] as const]
    : GROUPS.map(([after, heading]) => [heading, uses.filter((use) => use.after_rename === after)] as const)
  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm text-ink" data-testid="column-uses">
      {rows !== null && <p data-testid="column-uses-rows">{rowsWords(rows)}</p>}
      {groups.map(([heading, lines]) => lines.length > 0 && (
        <LinkSection key={heading} heading={heading} count={lines.length} testid="column-uses-group">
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
