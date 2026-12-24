import { z } from 'zod'
import { sql } from './db'
import { AppError } from './errors'
import { rowTitles, rowTitlesWithin } from './row-titles'
import { storedTable } from './views'

// #1650: a person's stars. Every function takes the caller and touches only
// their own rows. What is shown is decided each time by rowTitles, which
// answers for the rows an ordinary list read by this person would return: a
// star on a record they may no longer read is kept, and never mentioned.

interface RowRef {
  table: string
  row_id: string
}
interface Star extends RowRef {
  title: string
  status: string | null
  finished: boolean
}

const refSchema = z.object({ table: z.string().min(1).max(140), row_id: z.string().min(1).max(400) })
const moveSchema = refSchema.extend({ above: refSchema.nullable() })

function parse<T>(schema: z.ZodType<T>, body: unknown, expected: string): T {
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new AppError('ValidationError', `Expected ${expected}`)
  return parsed.data
}

// A record seen through a view is its base Table's record, with one star.
const stored = async (ref: RowRef): Promise<RowRef> => ({ table: await storedTable(ref.table), row_id: ref.row_id })
const same = (a: RowRef) => (b: RowRef) => a.table === b.table && a.row_id === b.row_id

const ownStars = (db: typeof sql, person: string) => db<RowRef[]>`
  select ref_table as table, ref_name as row_id from starred_record
  where person = ${person} order by place desc, created_at desc, ref_table, ref_name`

// One change to a person's order at a time, so two tabs never give two stars one place.
const lockOrder = (tx: typeof sql, person: string) =>
  tx`select pg_advisory_xact_lock(hashtextextended(${`starred_record:${person}`}, 1650))`

/** How long the stars wait for an outside data source before the rest are shown without its own (#1682). */
const SOURCE_WAIT = 2_000

/** The person's stars on records they may read now, in their own order. `waiting_for` names the Tables whose outside
 *  source has not answered yet, so the page can ask again and wait (`everySource`), and the others show meanwhile. */
export async function listStars(person: string, everySource = true): Promise<{ stars: Star[]; waiting_for?: string[] }> {
  const refs = await ownStars(sql, person)
  const key = (r: RowRef) => JSON.stringify([r.table, r.row_id])
  const { titles, late } = await rowTitlesWithin(person, refs, { withStatus: true }, everySource ? undefined : SOURCE_WAIT)
  const readable = new Map(titles.map((r) => [key(r), r]))
  const stars = refs.flatMap((ref) => {
    const row = readable.get(key(ref))
    if (!row) return []
    return [{ table: ref.table, row_id: ref.row_id, title: row.title, status: row.status ?? null, finished: !!row.retired || !!row.finished }]
  })
  return late.length ? { stars, waiting_for: late } : { stars }
}

/** Star a record, on top of the person's list. Starring it again changes nothing. */
export async function addStar(person: string, body: unknown): Promise<void> {
  const ref = await stored(parse(refSchema, body, '{ table, row_id }'))
  // The same words for a missing record and one closed to the person.
  if (!(await rowTitles(person, [ref])).length) throw new AppError('NotFoundError', 'No such record')
  await sql.begin(async (t) => {
    const tx = t as unknown as typeof sql
    await lockOrder(tx, person)
    await tx`
      insert into starred_record (person, ref_table, ref_name, place)
      select ${person}, ${ref.table}, ${ref.row_id}, coalesce(max(place), 0) + 1 from starred_record where person = ${person}
      on conflict do nothing`
  })
}

/** Take the person's star off a record, whether or not they may still read it. */
export async function removeStar(person: string, asked: RowRef): Promise<void> {
  const ref = await stored(asked)
  await sql`delete from starred_record where person = ${person} and ref_table = ${ref.table} and ref_name = ${ref.row_id}`
}

/** Put a starred record just above another one, or at the bottom (`above: null`). */
export async function moveStar(person: string, body: unknown): Promise<void> {
  const asked = parse(moveSchema, body, '{ table, row_id, above: { table, row_id } | null }')
  const ref = await stored(asked)
  const above = asked.above && await stored(asked.above)
  // A star on a record closed to the person is as good as none, so the answer never says the record is there.
  const refs = above ? [ref, above] : [ref]
  const readable = await rowTitles(person, refs)
  if (!refs.every((r) => readable.some(same(r)))) throw new AppError('NotFoundError', 'Not starred')
  await sql.begin(async (t) => {
    const tx = t as unknown as typeof sql
    await lockOrder(tx, person)
    const order = [...await ownStars(tx, person)]
    const from = order.findIndex(same(ref))
    if (from < 0) throw new AppError('NotFoundError', 'Not starred')
    const [moved] = order.splice(from, 1)
    const to = above ? order.findIndex(same(above)) : order.length
    if (to < 0) throw new AppError('NotFoundError', 'Not starred')
    order.splice(to, 0, moved!)
    await tx`
      update starred_record s set place = o.place
      from unnest(${order.map((r) => r.table)}::text[], ${order.map((r) => r.row_id)}::text[], ${order.map((_, i) => order.length - i)}::int[])
        as o(ref_table, ref_name, place)
      where s.person = ${person} and s.ref_table = o.ref_table and s.ref_name = o.ref_name`
  })
}

/** Take the person's star off every finished record they may read now. */
export async function clearFinishedStars(person: string): Promise<void> {
  const finished = (await listStars(person)).stars.filter((s) => s.finished)
  await sql`
    delete from starred_record s
    using unnest(${finished.map((r) => r.table)}::text[], ${finished.map((r) => r.row_id)}::text[]) as f(ref_table, ref_name)
    where s.person = ${person} and s.ref_table = f.ref_table and s.ref_name = f.ref_name`
}
