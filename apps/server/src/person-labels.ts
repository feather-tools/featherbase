import type { OutsideStanding, PersonLabel } from 'shared'
import { sql } from './db'
import { scopedWhere } from './query'
import { fieldKey, readableFields, readableTitles, recordKey as key, type RecordRef as Ref } from './record-titles'
import { ownCodes, shownCodes, type OwnCodes } from './person-codes'
import { describePeople, peopleDescriberState } from './person-standing'

// #1345, #1810: the Person Label, the one source of who a person is. Every place that describes a person reads
// `code · role at place` from here, worked out once per request and in one batch, so no surface asks per row.
// shared/person-label.ts puts it into words.
//
// Two layers. The platform's own: the person's codes (person-codes.ts) and email, read through Person as the viewer.
// Then the app that says who people are (`people.describe`, #1267: Dash, from StyleHR's Employee rows) adds their
// standing, code, job, business role and store: the store and the business role only where the viewer may read that
// record, and read as its own title, so nothing the viewer cannot read reaches them through a label (item 10).

export type { PersonLabel } from 'shared'

/** How long a list waits for the app that describes people (item 2). */
export const DESCRIBE_WAIT_MS = 300

/** What a person's own record says of them, each where the viewer may read it. */
interface Describable { email: string | null; external_label: string | null; external_position: string | null; external_company: string | null; built_in: boolean }

/** THE VIEWER RULE (#1810, #1771): of these people, those whose full line this viewer may be told, which is those whose
 *  Person record they may read; with each one's email, External Label, Position and Company where they may read those. This is the only place
 *  that decides it: every label, and every search by code, asks here. Whether a person's name is a link is a separate
 *  question (people-directory.ts `openablePeople`), so widening this makes no link that does not open. */
export async function describable(ids: string[], viewer: string): Promise<Map<string, Describable>> {
  const scoped = ids.length ? await scopedWhere('Person', viewer, []).catch(() => null) : null
  if (!scoped) return new Map()
  const { table, where, cols, readExpression } = scoped
  const column = (name: string) => (cols.has(name) ? readExpression(name) : sql`null::text`)
  const rows = await sql<(Describable & { row_id: string })[]>`select row_id, nullif(${column('email')}, '') as email, ${column('external_label')} as external_label,
      nullif(trim(${column('external_position')}), '') as external_position, nullif(trim(${column('external_company')}), '') as external_company, coalesce(built_in, false) as built_in
    from ${sql(table)} where ${where} and row_id = any(${ids})`
  return new Map(rows.map((r) => [r.row_id, r]))
}

/** The labels of `persons` as `viewer` may see them. A person the viewer may not be told about gets none. */
export async function personLabels(persons: readonly string[], viewer: string, wait = DESCRIBE_WAIT_MS): Promise<Map<string, PersonLabel>> {
  const wanted = [...new Set(persons.filter(Boolean))]
  const labels = new Map<string, PersonLabel>()
  const people = await describable(wanted, viewer)
  if (!people.size) return labels
  const ids = [...people.keys()]
  const own = await ownCodes(ids, viewer)
  for (const id of ids) {
    const mine = own.get(id)?.current ?? []
    const email = people.get(id)!.email
    labels.set(id, { ...codeParts(mine[0], mine.slice(1)), ...(email ? { email } : {}) })
  }
  // The app layer: never longer than `wait` (item 2). It cannot fail on the app: describePeople reads a
  // failing or late app as unknown, and the record checks treat a refusal as unreadable.
  const described = await within(wait, appLayer(ids, viewer, own))
  for (const [id, person] of people) {
    // What their own record says of someone from outside holds whatever the app says, unless it says they are staff.
    // Only the bare word External waits for an app that is ready and doesn't know them.
    const said = described?.get(id)
    const layer = said && said.standing !== 'external' ? said : person.built_in ? undefined : fromOutside(person) ?? said
    if (layer) labels.set(id, { ...layer, ...(person.email ? { email: person.email } : {}) })
  }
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
 *  the job they hold (the first the app names), its business role and its store, each record only where the viewer may
 *  read it. Someone the app says is not staff is `external`; someone it cannot answer for is left out. */
async function appLayer(ids: string[], viewer: string, own: Map<string, OwnCodes>): Promise<Map<string, PersonLabel>> {
  const standing = await describePeople(ids)
  // With no app describing people every standing is 'none' too, and that calls nobody external.
  const outsiders = [...standing.values()].some((s) => s.status === 'none') && await peopleDescriberState() === 'ready'
  const codes = await shownCodes(ids, viewer, own, new Map([...standing].flatMap(([id, s]) => (s.code ? [[id, s.code] as const] : []))))
  const refs: Ref[] = []
  for (const s of standing.values()) {
    const job = s.jobs[0]
    if (job?.site) refs.push({ table: job.site.table, row_id: job.site.id })
    if (job?.business_role) refs.push({ table: job.business_role.table, row_id: job.business_role.id })
  }
  const titles = await readableTitles(refs, viewer)
  // #1345 (Codex): a leaving day only where the viewer may read the field it comes from.
  const dayFields = [...standing.values()].flatMap((st) => (st.left_on_from ? [{ table: st.left_on_from.table, row_id: st.left_on_from.id, column: st.left_on_from.column }] : []))
  const days = await readableFields(dayFields, viewer)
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
      if (place) label.place = place
    }
    shown.set(id, label)
  }
  return shown
}

