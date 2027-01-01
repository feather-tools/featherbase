// #1213: someone new, who is not on the staff list, says who they are before their account is made: what they are, what they
// do, for which company, with which store, and who here should know. It gives no access. Whoever decides on their access
// reads it, and once somebody has given them any, a consultant's or vendor's words go onto their Person.
//
// Two searches help them write it, for somebody who has proved a Google or Microsoft account but has none here yet (the
// caller checks that: waitingSignIn). So they answer little: three letters of a name at least, then a few names, each with
// a job and a place; never an email, a phone or a code.
import { randomBytes } from 'node:crypto'
import { personMetaText, type NamedPerson } from 'shared'
import { z } from 'zod'
import { sql } from './db'
import { saveDoc } from './document'
import { AppError } from './errors'
import { namedPeople, offered } from './people-directory'
import { personLabels } from './person-labels'
import { nameIn } from './person-name'
import { DESCRIBE_MS, peopleDescriberState } from './person-standing'
import { publishUserEvent } from './realtime'
import { runAsSystemActor } from './system-actor'

export const THEY_ARE = ['Consultant', 'Vendor', 'New Joiner'] as const
/** The most people one newcomer may have told. */
const MOST_TOLD = 5
/** One line: what is written ends in a notice and on a Person. */
export const oneLine = (text: string) => text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
const words = z.string().transform(oneLine).pipe(z.string().max(140, 'Keep it under 140 characters'))
const schema = z.object({
  they_are: z.enum(THEY_ARE),
  what_they_do: words.pipe(z.string().min(1, 'Say what you do')),
  company: words.optional(),
  place: words.optional(),
  told: z.array(z.string()).max(MOST_TOLD, `Pick ${MOST_TOLD} people at most`).optional(),
}).strict()
export type Said = z.infer<typeof schema>

/** What the page sent, or a refusal that names the box. */
export function readIntroduction(body: unknown): Said {
  const parsed = schema.safeParse(body)
  if (parsed.success) return parsed.data
  const [issue] = parsed.error.issues
  throw new AppError('ValidationError', issue!.message, { [String(issue!.path[0] ?? 'they_are')]: issue!.message })
}

const like = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`)

export interface Colleague { id: string; name: string; does: string }

/** Who may be named: somebody with an account here who is not from outside. */
const here = () => sql`${offered()} and external_label is null`

/** People here whose name has a word that begins with `q`: not those who left, nor those from outside. Where an app says who
 *  people are, only those it says are on the staff now, so nobody who left shows while it does not answer. */
export async function colleagues(q: string): Promise<Colleague[]> {
  const typed = q.trim()
  if (typed.length < 3) return []
  const [starts, later] = [`${like(typed)}%`, `% ${like(typed)}%`]
  const rows = await sql`select row_id, full_name, display_name from person
    where ${here()} and (full_name ilike any(${[starts, later]}) or display_name ilike any(${[starts, later]}))
    order by lower(coalesce(nullif(trim(display_name), ''), full_name)) collate "C", row_id limit 20`
  const [labels, describer] = await Promise.all([personLabels(rows.map((r) => String(r.row_id)), 'Administrator', DESCRIBE_MS), peopleDescriberState()])
  return rows.flatMap((r) => {
    const { standing, role, place, place_code, town } = labels.get(String(r.row_id)) ?? {}
    if (describer === 'none' ? standing !== undefined && standing !== 'current' : standing !== 'current') return []
    return [{ id: String(r.row_id), name: nameIn(r), does: personMetaText({ role, place, place_code, town }) }]
  }).slice(0, 8)
}

/** Companies already written on somebody from outside, so that one company is not spelled three ways. */
export async function companies(q: string): Promise<string[]> {
  const typed = q.trim()
  if (typed.length < 2) return []
  const rows = await sql`select min(trim(external_company)) as company from person
    where external_company ilike ${`%${like(typed)}%`} group by lower(trim(external_company)) order by lower(trim(external_company)) collate "C" limit 5`
  return rows.map((r) => String(r.company))
}

/** Keeps what `person`, just made, said, and tells the people they picked. Once: later words change nothing. */
export async function introduce(person: string, said: Said): Promise<void> {
  const told = said.told?.length ? (await sql`select row_id from person where ${here()} and row_id = any(${[...new Set(said.told)]})`).map((r) => String(r.row_id)) : []
  const company = said.they_are === 'New Joiner' ? null : said.company || null
  const made = await sql`insert into introduction ${sql({ row_id: randomBytes(5).toString('hex'), created_by: person, updated_by: person, person, they_are: said.they_are,
    what_they_do: said.what_they_do, company, place: said.place || null })} on conflict (person) do nothing returning row_id`
  if (!made.length || !told.length) return
  const [who] = await sql`select full_name, display_name, email from person where row_id = ${person}`
  const subject = `Named you when asking for an account: ${oneLine(nameIn(who) || String(who?.email ?? 'someone')).slice(0, 60)} · ${said.they_are}, ${said.what_they_do}${company ? ` at ${company}` : ''}`.slice(0, 140)
  for (const one of told) {
    await sql`insert into notification_log ${sql({ row_id: randomBytes(5).toString('hex'), created_by: person, updated_by: person, for_user: one, subject,
      ref_table: 'Person', ref_name: person, read: false })}`
    publishUserEvent(one, 'notification', { subject })
  }
}

export interface Introduction { they_are: string; what_they_do: string; company: string | null; place: string | null; told: NamedPerson[] }

/** What `person` said, for `viewer` who decides on their access. */
export async function introductionOf(person: string, viewer: string): Promise<Introduction | null> {
  const [row] = await sql`select they_are, what_they_do, company, place from introduction where person = ${person}`
  if (!row) return null
  // Who was told is in the notices themselves (introduce).
  const told = (await sql`select for_user from notification_log where created_by = ${person} and ref_table = 'Person' and ref_name = ${person} order by created_at, row_id`).map((r) => String(r.for_user))
  const named = await namedPeople(told, viewer)
  return { they_are: String(row.they_are), what_they_do: String(row.what_they_do), company: row.company as string | null, place: row.place as string | null, told: told.flatMap((id) => named[id] ?? []) }
}

/** Somebody has given them access, so what a consultant or vendor said stands on their Person, where nobody has written
 *  anything of the kind. */
export async function acceptIntroduction(person: string, by: string): Promise<void> {
  // #2005: several requests let the same person in at the same moment. The one that finds the Person changed under it
  // looks again: another has written it by then, and nothing is left to do.
  for (let tries = 1; ; tries++) {
    const [row] = await sql`select i.they_are, i.what_they_do, i.company, p.updated_at from introduction i join person p on p.row_id = i.person
      where i.person = ${person} and i.they_are in ('Consultant', 'Vendor') and p.external_label is null and p.external_position is null and p.external_company is null`
    if (!row) return
    try {
      await runAsSystemActor(by, () => saveDoc('Person', { row_id: person, updated_at: row.updated_at, external_label: row.they_are, external_position: row.what_they_do, external_company: row.company }, by))
      return
    } catch (error) {
      if (tries === 3 || !(error instanceof AppError) || error.type !== 'ConflictError') throw error
    }
  }
}
