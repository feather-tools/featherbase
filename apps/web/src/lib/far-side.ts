// How a group's rows read by what they point to: the UI kit's (#1676). The map's own words for a group are here.
import type { FarSide } from '@featherbase/ui-kit'

export { GROUP_ROWS, farSideCode, farSides, groupFacts, groupRowFields, linksOnly, type FarSide, type RecordRef } from '@featherbase/ui-kit'

/** The one Table the group's rows point to, when every row has exactly one far
 *  side and all are in that Table; else none (the group keeps its own name). */
export function farSideTable(rows: FarSide[][]): string | undefined {
  const tables = new Set(rows.map((sides) => (sides.length === 1 ? sides[0]!.table : undefined)))
  const [only] = tables
  return tables.size === 1 && only ? only : undefined
}

/**
 * A Map group box in words: the far-side Table when every row points to one
 * ("Employee", "through Job Assignment"), else the group's own Table; the link
 * only when the group's Table points at the record by more than one.
 */
export function groupBoxWords({ group, farSide, via }: { group: string; farSide?: string; via?: string }): { title: string; detail?: string } {
  const detail = [farSide ? `through ${group}` : '', via ? `via ${via}` : ''].filter(Boolean).join(' · ')
  return detail ? { title: farSide ?? group, detail } : { title: farSide ?? group }
}
