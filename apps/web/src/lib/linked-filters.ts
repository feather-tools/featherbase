// Retired Explore addresses (#1276 B3), read as the list they showed, filtered by the Linked to chain that led there.
import { type Filter } from '@featherbase/ui-kit'
import { linkRowsTable, type TableMeta } from './meta'

/** One step of a retired Explore chain, as its `chain=` address spelled it. */
export interface ExploreStep {
  mode: 'backlink' | 'child' | 'viabacklink'
  table: string
  column: string
  via?: string
}

function isExploreStep(value: unknown): value is ExploreStep {
  if (typeof value !== 'object' || value === null) return false
  const s = value as Record<string, unknown>
  if (s.mode !== 'backlink' && s.mode !== 'child' && s.mode !== 'viabacklink') return false
  if (typeof s.table !== 'string' || typeof s.column !== 'string') return false
  if (s.mode === 'viabacklink') return typeof s.via === 'string'
  return s.via === undefined
}

function parseJson(raw: string | undefined): unknown {
  if (!raw) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

/** The Tables an Explore address names, whose metadata decides how much of it still resolves. */
export function exploreTables(search: { root?: string; chain?: string }): string[] {
  const raw = parseJson(search.chain)
  const steps = (Array.isArray(raw) ? raw.slice(0, 2) : []).filter(isExploreStep)
  return [...new Set([search.root, ...steps.flatMap((s) => [s.table, s.via])].filter((t): t is string => Boolean(t)))]
}

/** Whether an Explore step still holds: its Tables and its link are still there. */
function stepResolves(step: ExploreStep, upstream: string, metaOf: (t: string) => TableMeta | undefined): boolean {
  const down = metaOf(step.table)
  if (!down) return false
  const refersTo = (m: TableMeta | undefined, column: string, to: string) =>
    Boolean(m?.columns.some((c) => c.column_name === column && c.column_type === 'Reference' && linkRowsTable(c) === to))
  if (step.mode === 'backlink') return refersTo(down, step.column, upstream)
  if (step.mode === 'child')
    return Boolean(metaOf(upstream)?.columns.some((c) => c.column_name === step.column && c.column_type === 'Sub-table' && c.row_table === step.table))
  return down.columns.some((c) => c.column_type === 'Sub-table' && c.row_table === step.via) && refersTo(metaOf(step.via!), step.column, upstream)
}

/**
 * B3: an Explore address as the list it showed last, filtered by the chain
 * that led there: the last pane's Table, linked to the pane before it, linked
 * to the first pane's picked rows. An address is user input, and what it names
 * may since have gone: the chain stops at the last step that still resolves
 * against the current metadata, and a root that is gone opens no list.
 */
export function exploreToList(search: { root?: string; chain?: string; select?: string }, metaOf: (t: string) => TableMeta | undefined): { table: string; filters: Filter[] } | null {
  if (!search.root || !metaOf(search.root)) return null
  const rawChain = parseJson(search.chain)
  const chain: ExploreStep[] = []
  let at = search.root
  for (const s of Array.isArray(rawChain) ? rawChain.slice(0, 2) : []) {
    if (!isExploreStep(s) || !stepResolves(s, at, metaOf)) break
    chain.push(s)
    at = s.table
  }
  const rawSelect = parseJson(search.select)
  const select = Array.isArray(rawSelect) && rawSelect.every((n) => typeof n === 'string') ? (rawSelect as string[]) : []
  let filters: Filter[] = select.length ? [['row_id', 'in', select]] : []
  let upstream = search.root
  for (const step of chain) {
    const spec = { table: upstream, filters }
    // A child step names its Sub-table column: two of them may hold one row Table (sales and returns).
    filters = step.mode === 'child' ? [['parentfield', '=', step.column], ['parent', 'related', spec]]
      : step.mode === 'viabacklink' ? [['row_id', 'related', { via: step.via, column: step.column, ...spec }]]
      : [[step.column, 'related', spec]]
    upstream = step.table
  }
  return { table: upstream, filters }
}
