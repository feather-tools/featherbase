// #859 (ADR 0019): a retired row is marked so, beside its name, in the Admin's list and on any package's page (#1665).
import { StatusPill } from './StatusPill'

export function RetiredBadge({ className }: { className?: string }) {
  // A border as well as the tint: on the form's own grey header the tint alone
  // all but vanished (verifier, #859).
  return <StatusPill tone="missing" className={`border border-ink-subtle ${className ?? ''}`}><span data-testid="retired-badge">Retired</span></StatusPill>
}
