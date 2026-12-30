// #1267 step 3: who a person is to the organisation. The platform keeps no
// employee records; an app that does says it, through the read its manifest
// names as `people.describe` (Dash's answers from StyleHR's Employee rows, the
// same function its own screens use). The answer is never stored.
//
// The read runs as the app's own actor, so a person's standing is the truth,
// not whatever the viewer happens to be able to read. What it names (a job's
// store) is then kept only where the viewer may open it. A describer that is
// missing reads as 'none'; one that fails or is slow reads as 'unknown', which
// shows no badge and refuses nothing: a failed lookup must never lock a real
// employee out.
import { z } from 'zod'
import { sql } from './db'
import { getDoc } from './document'
import { activeApps } from './app-lifecycle'
import { runAsSystemActor } from './system-actor'
import { readableFields, readableTitles, recordKey } from './record-titles'
import { ownCodes, shownCodes } from './person-codes'
// Loaded when first needed, as view-as.ts does: a static import closes a start-up cycle.
const packages = () => import('./runtime-packages')

export type StandingStatus = 'current' | 'left' | 'none' | 'unknown'

export interface Standing {
  status: StandingStatus
  /** The person's employee code, when the app knows one; `standingFor` gives the one the viewer may see (#1810). */
  code: string | null
  /** Each job held today, with its store where the viewer may open it, and (#1345) the business role it
   *  gives where the viewer may open that. */
  jobs: { job: string; site?: { table: string; id: string; name: string; code_column?: string; town_column?: string }; business_role?: { table: string; id: string; name: string } }[]
  /** #1271: for someone who has left, the day they left, when the app knows it. */
  left_on?: string | null
  /** #1345: the field the day comes from; a viewer is told the day only where they may read it. */
  left_on_from?: { table: string; id: string; column: string }
}

/** How long the app has to answer before the person reads as 'unknown'. */
export const DESCRIBE_MS = 3000
/** The most people the app is asked about in one read: Dash answers for no more. */
const PER_READ = 200

const UNKNOWN: Standing = { status: 'unknown', code: null, jobs: [] }
const NONE: Standing = { status: 'none', code: null, jobs: [] }

const answerSchema = z.array(z.object({
  person: z.string(),
  status: z.enum(['current', 'left', 'none']),
  code: z.string().nullable().optional(),
  left_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  left_on_from: z.object({ table: z.string(), id: z.string(), column: z.string() }).optional(),
  jobs: z.array(z.object({
    job: z.string(),
    // #1918: which of its columns hold the short code people call it by, and its town. Featherbase reads them itself.
    site: z.object({ table: z.string(), id: z.string(), name: z.string(), code_column: z.string().optional(), town_column: z.string().optional() }).optional(),
    // #1345: the business role the job gives (#1218), for the Person Label.
    business_role: z.object({ table: z.string(), id: z.string(), name: z.string() }).optional(),
  })).optional(),
}))

/** The actor an app's describe read runs as: named, and System Manager only inside that read. */
export const describeActor = (app: string) => `people-describe:${app}`

type Describer = { app: string; describe: string }

/** The app that says who people are. 'none' when no installed app describes
 *  people; 'unavailable' when one does but cannot answer now (turned off, not
 *  loaded, waiting for activation): its people are then unknown, never External. */
async function describer(): Promise<Describer | 'none' | 'unavailable'> {
  // The installed manifests, not only the loaded ones: an app that failed to load still describes people.
  const installed = await sql`select name, enabled, activation_pending from installed_app
    where manifest -> 'people' ->> 'describe' is not null order by name`
  if (!installed.length) return 'none'
  const loaded = (await packages()).peopleDescribers()
  for (const row of installed) {
    const ready = row.enabled === true && row.activation_pending !== true && activeApps.has(String(row.name))
    const found = ready ? loaded.find((d) => d.app === String(row.name)) : undefined
    if (found) return found
  }
  return 'unavailable'
}

/** Whether any app can say who people are now: 'none' (no app describes people),
 *  'unavailable' (one does but cannot answer now) or 'ready'. */
export async function peopleDescriberState(): Promise<'none' | 'unavailable' | 'ready'> {
  const app = await describer()
  return typeof app === 'string' ? app : 'ready'
}

/** Each person's standing as the app says it, unfiltered. Internal: callers that
 *  show it to someone go through `standingFor`, which filters by the viewer.
 *  `recent`: an answer up to RECENT_MS old will do. For lines of text only, never for who may sign in. */
export async function describePeople(persons: string[], { recent = false }: { recent?: boolean } = {}): Promise<Map<string, Standing>> {
  const wanted = [...new Set(persons.filter(Boolean))]
  if (!wanted.length) return new Map()
  const app = await describer()
  if (typeof app === 'string') return new Map(wanted.map((person) => [person, app === 'none' ? NONE : UNKNOWN]))
  return recent ? await recentAnswers(app, wanted) : await askApp(app, wanted)
}

/** How long the app's answer is shared between requests: one page makes several at once. */
const RECENT_MS = 10_000
/** A read still under way is joined only this long after it began, so a slow one holds nobody else up. */
const JOIN_MS = 300
interface Said { asked: number; answer: Promise<Standing>; answered: boolean }
/** By app and person, as the app said it. Who may see any of it is decided on each request, by the caller. */
const recentlySaid = new Map<string, Said>()

/** Forgets what the app said lately. For tests, which change its answers. */
export const forgetRecentAnswers = () => recentlySaid.clear()

async function recentAnswers(app: Describer, wanted: string[]): Promise<Map<string, Standing>> {
  const now = performance.now()
  for (const [key, said] of recentlySaid) if (now - said.asked > RECENT_MS) recentlySaid.delete(key)
  const key = (person: string) => `${app.app}\u0000${app.describe}\u0000${person}`
  const usable = (said: Said | undefined) => said && (said.answered || now - said.asked < JOIN_MS)
  const missing = wanted.filter((person) => !usable(recentlySaid.get(key(person))))
  if (missing.length) {
    const asking = askApp(app, missing)
    for (const person of missing) {
      const said: Said = { asked: now, answered: false, answer: asking.then((all) => all.get(person)!) }
      recentlySaid.set(key(person), said)
      // No answer is not kept: the next request asks again.
      const forget = () => { if (recentlySaid.get(key(person)) === said) recentlySaid.delete(key(person)) }
      said.answer.then((standing) => { if (standing.status === 'unknown') forget(); else said.answered = true }, forget)
    }
  }
  const answers = wanted.map((person) => [person, recentlySaid.get(key(person))!.answer] as const)
  return new Map(await Promise.all(answers.map(async ([person, answer]) => [person, await answer] as const)))
}

async function askApp(app: Describer, wanted: string[]): Promise<Map<string, Standing>> {
  const out = new Map<string, Standing>()
  const actor = describeActor(app.app)
  let timer: ReturnType<typeof setTimeout> | undefined
  const reads = Array.from({ length: Math.ceil(wanted.length / PER_READ) }, (_, i) => wanted.slice(i * PER_READ, (i + 1) * PER_READ))
  const answer = await Promise.race([
    runAsSystemActor(actor, async () => {
      const runtime = await packages()
      const answers = await Promise.all(reads.map((some) => runtime.runGrant(app.app, 'read', app.describe, { payload: { persons: some } }, actor)))
      return answers.every(Array.isArray) ? answers.flat() : null
    }),
    new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), DESCRIBE_MS) }),
  ]).catch(() => 'failed' as const).finally(() => clearTimeout(timer))
  const parsed = answer === 'late' || answer === 'failed' ? null : answerSchema.safeParse(answer)
  const said = new Map((parsed?.success ? parsed.data : []).map((entry) => [entry.person, entry]))
  for (const person of wanted) {
    const entry = said.get(person)
    // A person the app answered for; a person it left out, while it answered at all, is unknown too.
    out.set(person, entry ? { status: entry.status, code: entry.code ?? null, jobs: entry.jobs ?? [],
      ...(entry.left_on ? { left_on: entry.left_on } : {}), ...(entry.left_on_from ? { left_on_from: entry.left_on_from } : {}) } : UNKNOWN)
  }
  return out
}

/** What a Person says of someone from outside. */
const OUTSIDE_COLUMNS = ['external_label', 'external_position', 'external_company'] as const

/** A person's standing as `viewer` may see it. Refuses a viewer who may not
 *  read the Person; drops each store the viewer may not open. */
export async function standingFor(person: string, viewer: string): Promise<Standing & Record<typeof OUTSIDE_COLUMNS[number], string | null>> {
  const row = await getDoc('Person', person, viewer)
  // A built-in account is nobody's employee and nobody from outside: it has no standing.
  const standing = row.built_in === true ? UNKNOWN : (await describePeople([person])).get(person)!
  // Each store and business role is kept only where the viewer may read it, named by its own title as the
  // viewer reads it, never by the app's words (#1345, Codex adversarial round 1).
  const titles = await readableTitles(standing.jobs.flatMap(({ site, business_role }) =>
    [site, business_role].filter((r): r is NonNullable<typeof r> => !!r).map((r) => ({ table: r.table, row_id: r.id }))), viewer)
  const named = (r?: { table: string; id: string }) => {
    const title = r && titles.get(recordKey({ table: r.table, row_id: r.id }))
    return r && title ? { table: r.table, id: r.id, name: title } : undefined
  }
  const jobs = standing.jobs.map(({ site, business_role, ...job }) => {
    const s = named(site), role = named(business_role)
    return { ...job, ...(s ? { site: s } : {}), ...(role ? { business_role: role } : {}) }
  })
  // #1810: the code the viewer may see, as the Person Label chooses it, never the app's as it came.
  const code = (await shownCodes([person], viewer, await ownCodes([person], viewer), new Map(standing.code ? [[person, standing.code]] : []))).get(person)?.code ?? null
  // #1345 (Codex): the day someone left is told only where the viewer may read the field it comes from.
  const { left_on_from: from, left_on: leftOn, ...rest } = standing
  const day = leftOn && from && (await readableFields([{ table: from.table, row_id: from.id, column: from.column }], viewer)).size ? { left_on: leftOn } : {}
  // These describe an External person only.
  const [external_label, external_position, external_company] = OUTSIDE_COLUMNS.map((c) => (standing.status === 'none' && typeof row[c] === 'string' && row[c] ? row[c] : null)) as [string | null, string | null, string | null]
  return { ...rest, ...day, code, jobs, external_label, external_position, external_company }
}
