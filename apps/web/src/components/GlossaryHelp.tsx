// #629: a "?" after a Table name or a column label that a glossary term describes. The component is the UI kit's
// (#1674), the same one an app's page shows; here its way to the glossary stays in the page.
import { Link } from '@tanstack/react-router'
import { GlossaryHelp as KitGlossaryHelp } from '@featherbase/ui-kit'
import { GLOSSARY_PATH, termAnchor } from '../lib/glossary'

export function GlossaryHelp({ table, column, className }: { table: string; column?: string; className?: string }) {
  return <KitGlossaryHelp table={table} column={column} className={className}
    toGlossary={(term, look) => <Link to={GLOSSARY_PATH} hash={termAnchor(term.id)} {...look} />} />
}
