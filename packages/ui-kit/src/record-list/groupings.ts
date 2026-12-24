// #1819: the ways to group a list that most pages want, each in a line:
//
//   groupings={[noGroups(), groupedBy({ name: 'stage', label: 'Stage', by: (job) => job.stage, order: ['Open', 'Done'] })]}
import { NO_GROUPS, sortRows } from './rules'
import type { RecordGroup, RecordGrouping } from './types'

/** All rows together, without a band. */
export const noGroups = <R>(label = 'None'): RecordGrouping<R> =>
  ({ name: NO_GROUPS, label, groups: (rows) => (rows.length ? [{ key: 'all', title: '', rows }] : []) })

/** A group for each word `by` says. Those in `order` come first, and are all there on a board; the rest go by name, and
 *  rows without a word last, under `none`. What else a grouping has (icon, drop, mayDrop) is passed on. */
export function groupedBy<R>({ by, order = [], none, ...grouping }: Omit<RecordGrouping<R>, 'groups'> & {
  by: (row: R) => string | null | undefined; order?: readonly string[]; none?: string
}): RecordGrouping<R> {
  return { ...grouping, groups(rows, { board }) {
    const words = new Map<string, R[]>(board ? order.map((word) => [word, []]) : [])
    for (const row of rows) { const word = by(row) ?? ''; words.set(word, [...words.get(word) ?? [], row]) }
    const rest = sortRows([...words.keys()].filter((word) => word && !order.includes(word)), 'asc', (word) => word)
    return [...order, ...rest, ''].filter((word) => words.has(word)).map((word): RecordGroup<R> =>
      ({ key: `${grouping.name}:${word}`, title: word || (none ?? `No ${grouping.label}`), value: word || null, rows: words.get(word)! }))
  } }
}
