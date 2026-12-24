import type { ReactNode } from 'react'
import { Chip, chipHue, statusHue, type ChipHue } from './Chip'
import { useRowDensity } from './TableLook'

// #1348 (board 1, Chips With Meaning): a Choice value is a chip. A status is green when live, amber when not
// yet, grey when finished, with its dot; a failure keeps red; every other value is a category and takes one of
// eight tints from its name, so it has the same colour on every page. Compact Rows drops the dot.
/** #1665: a source column (`source`, `lead_source`…) names where a row came from: a plain tag, not a coloured chip. */
export const isSourceColumn = (name: string) => /(^|_)source(_|$)/.test(name)

const FAILED = /\b(overdue|error|failed|rejected|blocked)\b/

export function indicatorHue(value: string): ChipHue {
  if (FAILED.test(value.toLowerCase())) return 'red'
  return statusHue(value) ?? chipHue(value)
}

/** `hue` overrides the value's own colour (a value being saved reads grey); `after` follows the label inside the chip. */
export function Indicator({ value, label, hue: shown, after }: { value: string; label: string; hue?: ChipHue; after?: ReactNode }) {
  const hue = shown ?? indicatorHue(value)
  const compact = useRowDensity() === 'compact'
  return <Chip hue={hue} dot={hue === 'green' || hue === 'amber' || hue === 'grey'} compact={compact}>{label}{after}</Chip>
}
