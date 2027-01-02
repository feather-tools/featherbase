import { fmtDayIST } from './dates'

// #1345, #1810: the Person Label. Every surface that describes a person reads who they are beside the name:
// `code · role at place (its code), town`. The server works the values out once (apps/server/src/person-labels.ts); these words are
// the one place they are put into a line, so a person reads the same everywhere.

/** A person's label, as the viewer may see it. Every part is optional. */
export interface PersonLabel {
  /** Their one code: the describing app's where the viewer may read it, else their latest-joined current one. */
  code?: string
  /** Their other current codes, each with its record where the viewer may open it. */
  more_codes?: { code: string; table?: string; row_id?: string }[]
  /** What they do and where: on the staff, their job and its store; from outside, their Position and Company. */
  role?: string
  place?: string
  /** The short code people call that place by, and its town, where the describing app says which columns hold them (#1918). */
  place_code?: string
  town?: string
  /** On the staff, or left it; or from outside, by their External Label (`external` where they have none). */
  standing?: 'current' | 'left' | OutsideStanding
  /** YYYY-MM-DD, with standing `left`. */
  left_on?: string
  email?: string
  /** Someone else named with them reads the same, so their email is shown too. */
  alike?: true
}

/** What someone from outside is, and the word for it. */
export type OutsideStanding = keyof typeof OUTSIDE_WORDS
export const OUTSIDE_WORDS = { consultant: 'Consultant', vendor: 'Vendor', 'group-company': 'Group Company', external: 'External' } as const
const isOutside = (standing: PersonLabel['standing']): standing is OutsideStanding => standing !== undefined && standing in OUTSIDE_WORDS

/** One part of the words beside a name, with what it is, so a narrow space can drop the role first. */
export interface PersonMetaPart {
  kind: 'code' | 'role' | 'place' | 'town' | 'standing' | 'left' | 'email'
  text: string
  /** What joins it to the part before it, where that is not ` · `. */
  joined?: ' at ' | ', '
}

const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
/** Whether a place's code or town adds anything to its name: "Kochi" says nothing more of "Kochi Warehouse". */
const saysMore = (place: string, more: string | undefined) => Boolean(more?.trim()) && !words(place).includes(words(more!))

/**
 * The words beside a person's name, in order:
 * - Former staff: `Former Staff · left 31-Aug-2026 · E1001`.
 * - Someone from outside: `Managing Director at Lakeside Fashions · Group Company`, each where known; with none of it, `External`.
 * - Otherwise `code · role at place`, each where known; with none of them, nothing.
 * A place reads `Lakeside (LKS), Kochi`: its code and town where known, and neither where the name says it already.
 * The email is added only where two people would otherwise read the same: `alike` on the label, or `withEmail`.
 * `choosing`: in a list to choose from, someone nothing else is known of reads by their email.
 */
export function personMeta(label: PersonLabel | undefined, { withEmail = false, choosing = false }: { withEmail?: boolean; choosing?: boolean } = {}): PersonMetaPart[] {
  if (!label) return []
  const parts: PersonMetaPart[] = []
  const work = [
    ...(label.role ? [{ kind: 'role' as const, text: label.role }] : []),
    ...(label.place ? [{ kind: 'place' as const, text: label.place + (saysMore(label.place, label.place_code) ? ` (${label.place_code})` : ''), ...(label.role ? { joined: ' at ' as const } : {}) }] : []),
    ...(label.place && saysMore(label.place, label.town) ? [{ kind: 'town' as const, text: label.town!, joined: ', ' as const }] : []),
  ]
  const code = label.code ? [{ kind: 'code' as const, text: label.code }] : []
  if (label.standing === 'left') {
    parts.push({ kind: 'standing', text: 'Former Staff' })
    if (label.left_on) parts.push({ kind: 'left', text: `left ${fmtDayIST(label.left_on)}` })
    parts.push(...code)
  } else if (isOutside(label.standing)) {
    parts.push(...work)
    if (label.standing !== 'external' || !work.length) parts.push({ kind: 'standing', text: OUTSIDE_WORDS[label.standing] })
  } else {
    parts.push(...code, ...work)
  }
  if (label.email && (withEmail || label.alike || (choosing && !parts.length))) parts.push({ kind: 'email', text: label.email })
  return parts
}

/** The same words as text: `E1001 · Store Manager at Lakeside`. */
export function personMetaText(label: PersonLabel | undefined, options?: { withEmail?: boolean; choosing?: boolean }): string {
  return personMeta(label, options).map((p, i) => (i ? (p.joined ?? ' · ') : '') + p.text).join('')
}

/** Whether two writings are one code: the same, or one with a prefix the other leaves out (`KL-RR-0001`, `RR-0001`). */
export function sameCode(a: string, b: string): boolean {
  const [short, long] = [a.trim().toLowerCase(), b.trim().toLowerCase()].sort((x, y) => x.length - y.length) as [string, string]
  return short !== '' && (short === long || (long.endsWith(short) && /[^\p{L}\p{N}]/u.test(long[long.length - short.length - 1]!)))
}

/** A person's name (#1813): the name people know them by, then their Full Name in brackets. Said once where the two are the
 *  same, whatever the letter case and spacing, or where one is missing. The only place the two are put together. */
export function personName(full: unknown, display: unknown): string {
  const [name, known] = [full, display].map((v) => String(v ?? '').trim()) as [string, string]
  const plain = (v: string) => v.replace(/\s+/g, ' ').toLowerCase()
  if (!name || !known || plain(name) === plain(known)) return name || known
  return `${known} (${name})`
}

/** A person in one line of text: their name, then who they are. `also`: what found them, said where the line does not
 *  already say it. The Person Label component draws the same line with the name as a link. */
export function personLine(name: string, label: PersonLabel | undefined, { withEmail, choosing, also }: { withEmail?: boolean; choosing?: boolean; also?: string } = {}): string {
  const more = also && !(label?.code && sameCode(label.code, also)) ? also : ''
  return [name, personMetaText(label, { withEmail, choosing: choosing || !name }), more].filter(Boolean).join(' · ') || '(no name)'
}

/** For a list of people: which of them need their email added so that no two read the same (item 11). */
export function needsEmail<T extends { title: string; person?: PersonLabel }>(people: readonly T[]): Set<T> {
  const seen = new Map<string, T[]>()
  for (const p of people) {
    const reads = `${p.title.trim().replace(/\s+/g, ' ').toLowerCase()}\u0000${personMetaText(p.person)}`
    seen.set(reads, [...(seen.get(reads) ?? []), p])
  }
  return new Set([...seen.values()].filter((same) => same.length > 1).flat())
}

/** #1496: a person named on a row, as POST /api/row_people answers: name, label, whether the viewer may open them. */
export interface NamedPerson { id: string; name: string; label?: PersonLabel; can_open: boolean }
/** #1496: …and, when a tester acting as them put them there (#1469), that tester. */
export type RowPerson = NamedPerson & { acting?: { tester: NamedPerson } }
/** #1496: POST /api/row_people's answer: row id → person column → who. */
export type RowPeople = Record<string, Record<string, RowPerson>>

/** #1496: the columns every Table names a person in: who created, last changed and (where rows can be retired) retired a row. */
export const PERSON_STAMPS = ['created_by', 'updated_by', 'retired_by'] as const

/** #1496: the words of the Act as mark, after the person's name: ` · by <tester> (acting)`. */
export const ACTING_WORD = '(acting)'
/** #1496: the mark's hover words. */
export const actingTitle = (tester: string, person: string) => `${tester} made this change while acting as ${person}. It counts as theirs.`
