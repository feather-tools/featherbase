import { needsEmail, type OutsideStanding, type PersonLabel } from 'shared'
import { sql } from './db'
import { withInstalledAppVersions } from './app-lifecycle'
import { scopedWhere } from './query'
import { fieldKey, readableFields, readableTitles, recordKey as key, type RecordRef as Ref } from './record-titles'
import { isSignedInPerson, ownCodes, shownCodes, type OwnCodes } from './person-codes'
import { shownNames } from './person-name'
import { describePeople, peopleDescriberState } from './person-standing'

// #1345, #1810: the Person Label, the one source of who a person is. Every place that describes a person reads
// `code · role at place` from here, worked out once per request and in one batch, so no surface asks per row.
// shared/person-label.ts puts it into words.
//
// Two layers. The platform's own: the person's codes (person-codes.ts), what their record says of someone from outside,
// and their email. Then the app that says who people are (`people.describe`, #1267: Dash, from StyleHR's Employee rows)
// adds their standing, code, job, business role and store, the last two by their records' own titles.
//
// THE VIEWER RULE (the owner, 24-Dec-2026, #1810): everyone signed in is told who anyone is, in those words and no
// others. The rest of a label, their email, their other codes and the day they left, goes to a viewer who may read it.
// An automation is told only of people it may read, and of a store or role only where it may read that too. Whether a
// person's name is a link is a separate question (people-directory.ts `openablePeople`), and so is who is found by a code.

export type { PersonLabel } from 'shared'

/** How long a list waits for the app that describes people (item 2). */
export const DESCRIBE_WAIT_MS = 300

/** What a person's own record says of them. */
interface Describable { email: string | null; external_label: string | null; external_position: string | null; external_company: string | null; built_in: boolean }

/** Of these people, those whose Person record this viewer may read, with each one's email, External Label, Position and
 *  Company where they may read those. A search by code finds only these (people-directory.ts `knownBy`). */
export async function readablePeople(ids: string[], viewer: string): Promise<Map<string, Describable>> {
  const scoped = ids.length ? await scopedWhere('Person', viewer, []).catch(() => null) : null
  if (!scoped) return new Map()
  const { table, where, cols, readExpression } = scoped
  const column = (name: string) => (cols.has(name) ? readExpression(name) : sql`null::text`)
  const rows = await sql<(Describable & { row_id: string })[]>`select row_id, nullif(${column('email')}, '') as email, ${column('external_label')} as external_label,
      nullif(trim(${column('external_position')}), '') as external_position, nullif(trim(${column('external_company')}), '') as external_company, coalesce(built_in, false) as built_in
    from ${sql(table)} where ${where} and row_id = any(${ids})`
  return new Map(rows.map((r) => [r.row_id, r]))
}

/** What these people's own records say of them to anyone signed in: never their email. */
async function tellable(ids: string[]): Promise<Map<string, Describable>> {
  const rows = await sql<(Describable & { row_id: string })[]>`select row_id, null as email, external_label, nullif(trim(external_position), '') as external_position,
      nullif(trim(external_company), '') as external_company, coalesce(built_in, false) as built_in from person where row_id = any(${ids})`
  return new Map(rows.map((r) => [r.row_id, r]))
}

/** The labels of `persons`, everyone one page or list names, as `viewer` may see them. A person nothing may be said of gets
 *  none. Where two of them read the same, each is `alike`, if the viewer may read their email. */
export async function personLabels(persons: readonly string[], viewer: string, wait = DESCRIBE_WAIT_MS): Promise<Map<string, PersonLabel>> {
  const wanted = [...new Set(persons.filter(Boolean))]
  const labels = new Map<string, PersonLabel>()
  if (!wanted.length) return labels
  const readable = await readablePeople(wanted, viewer)
  const everyone = await isSignedInPerson(viewer)
  const people = everyone ? await tellable(wanted) : readable
  if (!people.size) return labels
  const ids = [...people.keys()]
  const own = await ownCodes(ids, viewer)
  for (const id of ids) {
    const mine = own.get(id)?.current ?? []
    labels.set(id, codeParts(mine[0], mine.slice(1)))
  }
  // The app layer: never longer than `wait` (item 2). It cannot fail on the app: describePeople reads a
  // failing or late app as unknown, and the record checks treat a refusal as unreadable.
  const described = await within(wait, appLayer(ids, viewer, own, everyone))
  // While the app that says which code is theirs does not answer, the platform's own code for someone is told only to a
  // viewer who may read that person: it can be another one than they are otherwise told.
  const silent = ids.some((id) => !readable.has(id) && !described?.has(id)) && await peopleDescriberState() !== 'none'
  for (const [id, person] of people) {
    // What their own record says of someone from outside holds whatever the app says, unless it says they are staff.
    // Only the bare word External waits for an app that is ready and doesn't know them.
    const said = described?.get(id)
    const layer = said && said.standing !== 'external' ? said : person.built_in ? undefined : fromOutside(person) ?? said
    const { more_codes, left_on, ...label } = layer ?? (silent && !readable.has(id) ? {} as PersonLabel : labels.get(id)!)
    const mine = readable.get(id)
    const told = { ...label, ...(mine && more_codes ? { more_codes } : {}), ...(mine && left_on ? { left_on } : {}), ...(mine?.email ? { email: mine.email } : {}) }
    if (mine || Object.keys(told).length) labels.set(id, told)
    else labels.delete(id)
  }
  const names = await shownNames(ids)
  for (const { id, person } of needsEmail(ids.map((id) => ({ id, title: names.get(id) ?? '', person: labels.get(id) }))))
    if (person?.email) labels.set(id, { ...person, alike: true })
  return labels
}

const codeParts = (code: string | undefined, more: string[]): Pick<PersonLabel, 'code' | 'more_codes'> =>
  ({ ...(code ? { code } : {}), ...(more.length ? { more_codes: more.map((c) => ({ code: c })) } : {}) })

/** The External Label's choices. */
const OUTSIDE: Record<string, OutsideStanding> = { Consultant: 'consultant', Vendor: 'vendor', 'Group Company': 'group-company' }

/** What someone's own Person says of them as someone from outside (#1812); undefined with nothing filled in. */
const fromOutside = (p: Describable): PersonLabel | undefined =>
  p.external_label || p.external_position || p.external_company ? { standing: OUTSIDE[p.external_label ?? ''] ?? 'external',
    ...(p.external_position ? { role: p.external_position } : {}), ...(p.external_company ? { place: p.external_company } : {}) } : undefined

/** Resolves to the promise's value, or null after `ms`; the promise is left to finish on its own. */
export function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  work.catch(() => undefined)
  return Promise.race([work, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])
}

/** What the app that describes people says of each person it knows, as the viewer may see it: their standing, their code,
 *  the job they hold (the first the app names), its business role and its store. `everyone`: the viewer is signed in, so
 *  they are told both by name; otherwise each only where the viewer may read its record. Someone the app says is not staff is `external`; someone it cannot answer for is left out. */
async function appLayer(ids: string[], viewer: string, own: Map<string, OwnCodes>, everyone: boolean): Promise<Map<string, PersonLabel>> {
  const standing = await describePeople(ids, { recent: true })
  // With no app describing people every standing is 'none' too, and that calls nobody external.
  const outsiders = [...standing.values()].some((s) => s.status === 'none') && await peopleDescriberState() === 'ready'
  const codes = await shownCodes(ids, viewer, own, new Map([...standing].flatMap(([id, s]) => (s.code ? [[id, s.code] as const] : []))))
  const refs: Ref[] = [], places: (Ref & { column: string })[] = []
  for (const s of standing.values()) {
    const job = s.jobs[0]
    if (job?.site) {
      refs.push({ table: job.site.table, row_id: job.site.id })
      for (const column of [job.site.code_column, job.site.town_column]) if (column) places.push({ table: job.site.table, row_id: job.site.id, column })
    }
    if (job?.business_role) refs.push({ table: job.business_role.table, row_id: job.business_role.id })
  }
  // The platform's own reads, as the app is installed now: an app's page names only its own app's version, so a role, store
  // or leaving day kept by another app would be missing there, and one person would read differently from page to page.
  const titles = await withInstalledAppVersions(() => readableTitles(refs, everyone ? 'Administrator' : viewer))
  const about = places.length ? await withInstalledAppVersions(() => readableFields(places, everyone ? 'Administrator' : viewer)) : undefined
  // #1345 (Codex): a leaving day only where the viewer may read the field it comes from.
  const dayFields = [...standing.values()].flatMap((st) => (st.left_on_from ? [{ table: st.left_on_from.table, row_id: st.left_on_from.id, column: st.left_on_from.column }] : []))
  const days = await withInstalledAppVersions(() => readableFields(dayFields, viewer))
  const shown = new Map<string, PersonLabel>()
  for (const id of ids) {
    const s = standing.get(id)
    if (s?.status === 'none' && outsiders) shown.set(id, { standing: 'external' })
    if (!s || (s.status !== 'current' && s.status !== 'left')) continue
    const { code, more } = codes.get(id)!
    const label: PersonLabel = { standing: s.status, ...codeParts(code, more) }
    if (s.status === 'left' && s.left_on && s.left_on_from && days.has(fieldKey({ table: s.left_on_from.table, row_id: s.left_on_from.id, column: s.left_on_from.column })))
      label.left_on = s.left_on
    const job = s.jobs[0]
    if (job) {
      const role = job.business_role ? titles.get(key({ table: job.business_role.table, row_id: job.business_role.id })) : undefined
      // The job's words are what the Person page shows anyone who may read the person (#1267).
      label.role = role ?? job.job
      const place = job.site ? titles.get(key({ table: job.site.table, row_id: job.site.id })) : undefined
      if (place) {
        label.place = place
        const says = (column?: string) => (column && about?.get(fieldKey({ table: job.site!.table, row_id: job.site!.id, column }))) || undefined
        const code = says(job.site!.code_column), town = says(job.site!.town_column)
        if (code) label.place_code = code
        if (town) label.town = town
      }
    }
    shown.set(id, label)
  }
  return shown
}

