import { usePlatformRead, type GlossaryTerm } from '@featherbase/ui-kit'

// #629: the glossary, as GET /api/glossary answers it: the terms of every
// installed, turned-on app, then the instance's own, and whether this person
// may edit them, for the Glossary page. Every "?" is the UI kit's (#1674).

export interface Glossary {
  /** A write grant: rewording a term. */
  canEdit: boolean
  /** A create grant: adding one. */
  canAdd: boolean
  terms: GlossaryTerm[]
}

export const GLOSSARY_TOPIC = 'glossary'
export const GLOSSARY_PATH = '/featherbase/admin/glossary'
export const GLOSSARY_TABLE = 'Glossary Term'

/** The read every "?" shares. A term saved in the ordinary form shows on the next page that shows the glossary, which
 *  reads it again. */
export const useGlossary = () => usePlatformRead<Glossary>('/api/glossary', { topics: [GLOSSARY_TOPIC] })

/** Does the term match a search? Its name, its words to avoid and its
 *  definition, ignoring case. */
export function termMatches(term: GlossaryTerm, query: string): boolean {
  const q = query.trim().toLocaleLowerCase()
  if (!q) return true
  return [term.term, term.definition, ...term.avoid.map((a) => a.word)]
    .some((text) => text.toLocaleLowerCase().includes(q))
}

/** The terms in their groups, in the order the server sends them: each app
 *  under its title, then the instance's own. */
export function groupTerms(terms: readonly GlossaryTerm[]): { key: string; title: string; terms: GlossaryTerm[] }[] {
  const groups: { key: string; title: string; terms: GlossaryTerm[] }[] = []
  for (const term of terms) {
    const key = term.app ?? ''
    const group = groups.find((g) => g.key === key)
    if (group) group.terms.push(term)
    else groups.push({ key, title: term.appTitle ?? 'This instance', terms: [term] })
  }
  return groups
}

export function termAnchor(id: string): string {
  return `term-${id}`
}
