// #2025: a statement with a value took two trips to the database: one to ask the types of its parameters, one to send the
// values. The client library (patches/postgres@4.0.0.patch, the option `remember_types`) now remembers the types the
// database gave a statement the first time, and sends the statement and its values together after that.
//
// The rule it keeps: one trip only where the result is provably what two trips give, or a loud error. A remembered type
// may be out of date (another server changed the column), so a value goes in one trip only when what is sent does not
// depend on the type being right. Everything else is asked the old way. This file holds the library to that rule.
//
// NOT sandboxed: it counts trips through a proxy of its own, compares a client with the option on to one with it off, and
// changes a column through another connection, behind a client's back. It writes only to a schema of its own, dropped
// at the end.
import { randomUUID } from 'node:crypto'
import net from 'node:net'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { BIGINT_AS_NUMBER } from '../src/db'

const SCHEMA = `one_trip_${randomUUID().slice(0, 8)}`
const opened: postgres.Sql[] = []
const closing: (() => Promise<void>)[] = []

/** A client as db.ts makes its own, with the option on or off. */
function client(remember: boolean, url = config.databaseUrl): postgres.Sql {
  const sql = postgres(url, {
    max: 1, onnotice: () => {}, prepare: false, types: { bigint: BIGINT_AS_NUMBER }, remember_types: remember,
  }) as unknown as postgres.Sql
  opened.push(sql)
  return sql
}

/** A way to the database that counts each time the client sends something. A client that waits for an answer before it
 *  sends the rest sends twice; one that sends a statement whole sends once. */
async function countingProxy(): Promise<{ url: string; sends: () => number }> {
  const target = new URL(config.databaseUrl)
  let sends = 0
  const sockets = new Set<net.Socket>()
  const server = net.createServer((from) => {
    const to = net.connect(Number(target.port || 5432), target.hostname)
    for (const socket of [from, to]) { sockets.add(socket); socket.on('error', () => {}) }
    from.on('data', (data) => { sends++; to.write(data) })
    to.on('data', (data) => from.write(data))
    from.on('close', () => to.destroy())
    to.on('close', () => from.destroy())
  })
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
  closing.push(async () => { for (const socket of sockets) socket.destroy(); await new Promise((closed) => server.close(closed)) })
  const url = new URL(config.databaseUrl)
  url.hostname = '127.0.0.1'
  url.port = String((server.address() as net.AddressInfo).port)
  return { url: url.toString(), sends: () => sends }
}

let on: postgres.Sql
let off: postgres.Sql
/** Another connection: what it does, `on` and `off` do not see being done. */
let other: postgres.Sql

beforeAll(async () => {
  on = client(true); off = client(false); other = client(false)
  await other.unsafe(`create schema ${SCHEMA}`)
})
afterAll(async () => {
  await other.unsafe(`drop schema if exists ${SCHEMA} cascade`)
  await Promise.all(opened.map((sql) => sql.end({ timeout: 5 })))
  for (const close of closing) await close()
})

const outcome = async (work: () => Promise<unknown>): Promise<unknown> => {
  try { return await work() } catch (error) { return `ERROR ${(error as { code?: string }).code}` }
}

describe('trips to the database for one statement', () => {
  /** A client through a proxy of its own, and how many times it sends for one statement. */
  async function counted(remember: boolean) {
    const proxy = await countingProxy()
    const sql = client(remember, proxy.url)
    await sql`select 1`
    const sends = async (statement: () => Promise<unknown>): Promise<number> => {
      const before = proxy.sends()
      await statement()
      return proxy.sends() - before
    }
    /** Once to learn, then counted. */
    const second = async (statement: () => Promise<unknown>) => { await statement(); return sends(statement) }
    return { sql, sends, second }
  }

  it('a read as the permission checks make them takes two trips the first time and one after that', async () => {
    const { sql, sends } = await counted(true)
    const ask = (person: string, least: number, roles: string[]) => () =>
      sql`select relname from pg_class where relname = ${person} and relpages >= ${least} and relname::text = any(${roles}) and ${null}::text is null`
    expect(await sends(ask('pg_class', 0, ['pg_class', 'pg_type']))).toBe(2)
    expect(await sends(ask('pg_type', 1, ['pg_type']))).toBe(1)
    expect(await sends(ask('pg_class', 0, []))).toBe(1)
  })

  it('what the client sends that is no statement of the caller\'s does not make it forget', async () => {
    const { sql, sends } = await counted(true)
    const ask = () => sql`select relname from pg_class where relname = ${'pg_class'}`
    await ask()
    await sql`select ${'x'}::text as v`.describe()
    await sql`select ${'x'}::text as v`.cursor(1, () => {})
    expect(await sends(ask)).toBe(1)
  })

  it('with the option off every use takes two trips, as before', async () => {
    const { sql, sends } = await counted(false)
    const ask = (name: string) => () => sql`select relname from pg_class where relname = ${name}`
    expect([await sends(ask('pg_class')), await sends(ask('pg_type')), await sends(ask('pg_class'))]).toEqual([2, 2, 2])
  })

  it('a statement whose value depends on the type being right still takes two trips', async () => {
    const { sql, sends, second } = await counted(true)
    // A value given as JSON, a number written as text (it could be JSON), a list that is not of text, text as JSON.
    expect(await second(() => sql`select ${{ a: 1 } as never}::jsonb as v`)).toBe(2)
    expect(await second(() => sql`select ${'12.50'}::numeric as v`)).toBe(2)
    expect(await second(() => sql`select ${[1, 2]}::bigint[] as v`)).toBe(2)
    expect(await second(() => sql`select ${'hello'}::jsonb as v`)).toBe(2)
    // The same kinds where nothing depends on it: text, a number, a true or false, a date, a date as text, nothing.
    expect(await second(() => sql`select ${new Date(0)}::timestamptz as v`)).toBe(1)
    expect(await second(() => sql`select ${new Date(0)}::date as v`)).toBe(1)
    expect(await second(() => sql`select ${'hello'}::text as v`)).toBe(1)
    expect(await second(() => sql`select ${12}::numeric as v`)).toBe(1)
    expect(await second(() => sql`select ${true}::boolean as v`)).toBe(1)
    // True or false is read the same by every type, so it needs no boolean to go to.
    expect(await second(() => sql`select ${false}::text as v`)).toBe(1)
    expect((await sql`select ${false}::text as v, ${true}::boolean as w`)[0]).toEqual({ v: 'false', w: true })
    expect(await second(() => sql`select ${'2027-01-02'}::date as v`)).toBe(1)
    expect(await second(() => sql`select ${null}::jsonb as v`)).toBe(1)
    // A value that says its own type never needed the first trip.
    expect(await sends(() => sql`select ${sql.json({ a: 1 })} as v`)).toBe(1)
  })

  it('one text used with another kind of value is asked again, not guessed', async () => {
    const { sql, sends } = await counted(true)
    const sent = async (value: unknown) => {
      let answer: unknown
      const trips = await sends(async () => { answer = (await sql`select ${value as never}::jsonb as v`)[0]!.v })
      return [trips, answer]
    }
    expect(await sent(null)).toEqual([2, null])
    expect(await sent(null)).toEqual([1, null])
    expect(await sent({ a: 1 })).toEqual([2, { a: 1 }])
    expect(await sent('text')).toEqual([2, 'text'])
    expect(await sent(5)).toEqual([2, 5])
  })
})

describe('what is stored and read back is the same with the option on and off', () => {
  it('every kind of value the server sends', async () => {
    const table = `${SCHEMA}.kinds`
    await other.unsafe(`create table ${table} (seq bigserial, id int, t text, v varchar(140), i bigint, f double precision, n numeric(21,9), b boolean,
      d date, at timestamptz, j jsonb, ta text[], ia bigint[], raw bytea)`)
    const when = new Date('2027-01-02T10:20:30.456Z')
    const rows = (id: number): Record<string, unknown>[] => [
      { id, t: 'text', v: 'short', i: 13, f: 1.5, n: '12.500000000', b: true, d: '2027-01-02', at: when, j: other.json({ a: [1, 'x'] }), ta: ['a', 'b "c"', null], ia: [1, 2], raw: Buffer.from([0, 1, 255]) },
      { id, t: '007', v: '{"a":1}', i: '42', f: 0.1, n: 7, b: false, d: null, at: '2027-01-02T10:20:30.456Z', j: other.json('text'), ta: [], ia: [], raw: null },
      { id, t: null, v: null, i: null, f: null, n: null, b: null, d: null, at: null, j: other.json(5), ta: null, ia: null, raw: null },
      { id, t: 'true', v: '12', i: 9007199254740993n, f: -0, n: '-0.5', b: true, d: new Date('2027-03-04T00:00:00Z'), at: when, j: null, ta: ['null', ''], ia: ['3'], raw: Buffer.alloc(0) },
    ]
    const write = async (sql: postgres.Sql, id: number) => {
      // Twice over, so that the second round is sent from what the first one learned.
      for (let round = 0; round < 2; round++) {
        for (const row of rows(id)) {
          await sql`insert into ${sql(table)} (id, t, v, i, f, n, b, d, at, j, ta, ia, raw)
            values (${row.id as number}, ${row.t as string}, ${row.v as string}, ${row.i as number}, ${row.f as number}, ${row.n as string}, ${row.b as boolean},
              ${row.d as string}, ${row.at as Date}, ${row.j as never}, ${row.ta as string[]}, ${row.ia as number[]}, ${row.raw as Buffer})`
          await sql`insert into ${sql(table)} ${sql(row as never)}`
          await sql.unsafe(`insert into ${table} (id, t, i, b, ta) values ($1, $2, $3, $4, $5)`, [row.id, row.t, row.i, row.b, row.ta] as never[])
        }
        await sql`update ${sql(table)} set f = ${2.25}, j = ${{ raw: 'object' } as never} where id = ${id} and t = ${'text'} and i = any(${[13, 14]})`
      }
    }
    await write(on, 1)
    await write(off, 2)
    const read = (sql: postgres.Sql, id: number) => sql`
      select t, v, i, f, n, b, d, at, j, ta, ia, raw, t in ${sql(['text', '007'])} as listed, t = any(${['text', 'true']}) as named,
        ${'x'} || ${'y'} as joined, ${3}::int + ${4}::int as added, ${sql`${'frag'}::text`} as nested
      from ${sql(table)} where id = ${id} order by seq`
    const stored = await read(off, 2)
    expect(stored).toHaveLength(24)
    for (let round = 0; round < 2; round++) {
      expect(await read(on, 1)).toEqual(stored)
      expect(await read(off, 1)).toEqual(stored)
      expect(await read(on, 2)).toEqual(stored)
    }
  })

  // What the server gives a text depends on the types the caller declared (sql.typed), so what is learned from a use
  // with a declared type says nothing about a use without one.
  it('a text once used with a declared type, then without: as two trips', async () => {
    await other.unsafe(`create table ${SCHEMA}.padded (c char(5)); insert into ${SCHEMA}.padded values ('ab')`)
    const asked = async (sql: postgres.Sql) => {
      const answers: unknown[] = []
      for (let round = 0; round < 3; round++) {
        await sql.unsafe('select $1::jsonb as v, $2::int as w', [sql.typed('{"a":1}', 25), 1] as never[])
        answers.push(await sql.unsafe('select $1::jsonb as v, $2::int as w', ['7', 1]))
        await sql.unsafe('select $1 || $2 as v', [sql.typed(['a'], 1009), ['b']] as never[])
        answers.push(await sql.unsafe('select $1 || $2 as v', [['a', 'b'], ['c']] as never[]))
        await sql.unsafe(`select count(*)::int as n from ${SCHEMA}.padded where c = $1 and $2::int = 1`, [sql.typed('x', 25), 1] as never[])
        answers.push(await sql.unsafe(`select count(*)::int as n from ${SCHEMA}.padded where c = $1 and $2::int = 1`, ['ab   ', 1]))
      }
      return answers
    }
    const today = await asked(off)
    expect(today.slice(0, 3)).toEqual([[{ v: '7', w: 1 }], [{ v: '{"a","b"}{"c"}' }], [{ n: 1 }]])
    expect(await asked(on)).toEqual(today)
  })

  it('inside a transaction and inside a savepoint', async () => {
    const table = `${SCHEMA}.nested`
    await other.unsafe(`create table ${table} (t text, i bigint)`)
    const work = (sql: postgres.Sql) => sql.begin(async (tx) => {
      const seen: unknown[] = []
      for (let round = 0; round < 3; round++) {
        await tx`insert into ${tx(table)} (t, i) values (${`outer ${round}`}, ${round})`
        await tx.savepoint(async (inner) => {
          await inner`insert into ${inner(table)} (t, i) values (${`inner ${round}`}, ${round})`
          seen.push(await inner`select t, i from ${inner(table)} where i = ${round} and t = any(${[`outer ${round}`, `inner ${round}`]}) order by t`)
        })
        // A statement that fails inside a savepoint loses only the savepoint.
        await tx.savepoint((inner) => inner`insert into ${inner(table)} (t, i) values (${'lost'}, ${'not a number'})`).catch(() => {})
      }
      seen.push(await tx`select count(*)::int as n from ${tx(table)} where t <> ${'lost'}`)
      await tx`delete from ${tx(table)}`
      return seen
    })
    expect(await work(on)).toEqual(await work(off))
  })
})

// The column's type is changed by another connection, so nothing tells the client: what it remembers is out of date.
// Each line: what the column was, what it becomes, and the value then sent.
// What a Table's columns are stored as (table-engine.ts PG_TYPES), each with values as the server sends them. Every
// ordered pair is a change: the values of the type it was, and those of the type it becomes, sent once it has changed.
const COLUMN_TYPES: Record<string, unknown[]> = {
  'varchar(140)': ['abc', '7'],
  bigint: [7, '42'],
  'double precision': [1.5, 1e-7],
  'numeric(21,9)': ['12.500000000', 3],
  boolean: [true, 'false'],
  text: ['hello', '{"a":1}'],
  date: ['2027-01-02', new Date('2027-01-02T23:30:00Z')],
  timestamptz: [new Date(0), '2027-01-02T10:00:00.000Z'],
  jsonb: [{ a: 1 }, 'text'],
}
const EVERY_PAIR = Object.keys(COLUMN_TYPES).flatMap((was) => Object.keys(COLUMN_TYPES).filter((now) => now !== was)
  .flatMap((now) => [...COLUMN_TYPES[was]!, ...COLUMN_TYPES[now]!].map((value): [string, string, unknown, unknown] => [was, now, value, COLUMN_TYPES[was]![0]])))

const BEHIND_ITS_BACK: [was: string, now: string, value: unknown, warm?: unknown][] = [
  ['bigint', 'text', '007'],
  ['bigint', 'text', 7],
  ['jsonb', 'text', 'hello'],
  ['jsonb', 'text', { a: 1 }],
  ['numeric', 'bigint', '12.5'],
  ['numeric', 'text', '12.50'],
  ['double precision', 'text', 1.5],
  ['timestamptz', 'text', '2027-01-02T10:00:00.000Z'],
  ['timestamptz', 'text', new Date(0)],
  ['timestamptz', 'jsonb', new Date(0)],
  ['timestamptz', 'date', new Date('2027-01-02T23:30:00Z')],
  ['date', 'timestamptz', new Date('2027-01-02T23:30:00Z')],
  ['timestamptz', 'bigint', new Date(0)],
  ['timestamptz', 'timestamptz[]', new Date(0)],
  ['date', 'text', '2027-01-02'],
  ['uuid', 'text', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'],
  ['text', 'bigint', '7'],
  ['text', 'jsonb', '123'],
  ['text', 'jsonb', 'hello'],
  ['text', 'boolean', 'true'],
  ['varchar(140)', 'jsonb', 'true'],
  ['varchar(140)', 'text', 'plain'],
  ['boolean', 'text', true],
  ['boolean', 'bigint', true],
  ['boolean', 'jsonb', false],
  ['text', 'boolean', true],
  ['text', 'jsonb', true],
  ['bigint', 'boolean', false, 1],
  ['boolean', 'boolean[]', true],
  ['bigint', 'numeric', 7],
  ['bigint', 'jsonb', 7],
  ['bigint', 'jsonb', '{1,2}', 5],
  ['bigint', 'jsonb[]', '{1,2}', 5],
  ['bigint', 'boolean', 1],
  ['date', 'jsonb', '2027-01-02'],
  ['text[]', 'jsonb', ['a', 'b']],
  ['text[]', 'bigint[]', ['1', '2']],
  ['text[]', 'varchar(140)[]', ['a', 'b']],
  ['text', 'text[]', '{a,b}'],
  // Each of these fails if the rule is loosened: every remembered type declared, text that could be JSON sent as it
  // is, or a number declared (review of #2025).
  ['bigint', 'jsonb', '7'],
  ['numeric', 'jsonb', '12.50'],
  ['uuid', 'jsonb', 'true', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'],
  ['double precision', 'text', 1e-7],
  ['bigint[]', 'text', [1, 2]],
  ...EVERY_PAIR,
]

describe('a column whose type another server changed', () => {
  let n = 0
  async function changed(was: string, now: string, warm: unknown) {
    const table = `${SCHEMA}.behind_${n++}`
    await other.unsafe(`create table ${table} (c ${was})`)
    const statements = (sql: postgres.Sql) => ({
      insert: (value: unknown) => sql`insert into ${sql(table)} (c) values (${value as never})`,
      update: (value: unknown) => sql`update ${sql(table)} set c = ${value as never}`,
      find: (value: unknown) => sql`select count(*)::int as n from ${sql(table)} where c = ${value as never}`,
    })
    // Learned while the column is what it was, and used once from what was learned.
    for (const statement of Object.values(statements(on))) for (let round = 0; round < 3; round++) await outcome(() => statement(warm))
    await other.unsafe(`delete from ${table}; alter table ${table} alter column c type ${now} using null`)
    const stored = async () => (await other.unsafe(`select c::text as c from ${table}`)).map((row) => row.c)
    const empty = () => other.unsafe(`delete from ${table}`)
    return { statements, stored, empty }
  }

  it.each(BEHIND_ITS_BACK)('%s to %s, then %j: outside a transaction the answer is the one two trips give', async (was, now, value, warm = value) => {
    const { statements, stored, empty } = await changed(was, now, warm)
    const done = async (sql: postgres.Sql) => {
      const answers: unknown[] = []
      answers.push(await outcome(() => statements(sql).insert(value)), await stored())
      answers.push(await outcome(() => statements(sql).update(value)), await stored())
      answers.push(await outcome(() => statements(sql).find(value)))
      await empty()
      return answers
    }
    const today = await done(off)
    expect(await done(on)).toEqual(today)
    expect(await done(on)).toEqual(today)
  })

  it.each(BEHIND_ITS_BACK)('%s to %s, then %j: inside a transaction it is that answer or an error, and that answer the next time', async (was, now, value, warm = value) => {
    const { statements, stored, empty } = await changed(was, now, warm)
    for (const kind of ['insert', 'update', 'find'] as const) {
      const attempt = async (sql: postgres.Sql) => {
        const answer = await outcome(() => sql.begin(async (tx) => (statements(tx as unknown as postgres.Sql)[kind])(value)))
        const kept = await stored()
        await empty()
        return [answer, kept]
      }
      const today = await attempt(off)
      const first = await attempt(on)
      if (String(first[0]).startsWith('ERROR')) expect(first[1]).toEqual([])
      else expect(first).toEqual(today)
      expect(await attempt(on)).toEqual(today)
    }
  })

  it('a transaction over several changed Tables fails once, not once for each', async () => {
    const tables = ['a', 'b', 'c', 'd'].map((name) => `${SCHEMA}.several_${name}`)
    const work = (sql: postgres.Sql) => outcome(() => sql.begin(async (tx) => {
      for (const table of tables) await tx.unsafe(`insert into ${table} (c) values ($1)`, ['7'])
      return 'saved'
    }))
    for (const sql of [off, on]) {
      await other.unsafe(tables.map((table) => `drop table if exists ${table}; create table ${table} (c text)`).join(';'))
      expect([await work(sql), await work(sql)]).toEqual(['saved', 'saved'])
      await other.unsafe(tables.map((table) => `alter table ${table} alter column c type bigint using c::bigint`).join(';'))
      const tries = [await work(sql), await work(sql), await work(sql)]
      expect(tries.slice(1)).toEqual(['saved', 'saved'])
      if (sql === off) expect(tries[0]).toBe('saved')
    }
  })

  // Accepted (owner, 02-Jan-2027): a list sent to a column that was a list of text and has become plain text. The
  // database turns the list into text itself, and writes it a little differently from what two trips write. Neither is
  // a value anyone meant.
  it('a list of text to a column that became text is stored as the database writes a list', async () => {
    const { statements, stored, empty } = await changed('text[]', 'text', ['a', 'b'])
    await statements(off).insert(['a', 'b'])
    expect(await stored()).toEqual(['{"a","b"}'])
    await empty()
    await statements(on).insert(['a', 'b'])
    expect(await stored()).toEqual(['{a,b}'])
  })
})

describe('a column this client changes itself', () => {
  it('a column added, and a type changed, in and out of a transaction: the next use is right, with no error', async () => {
    const table = `${SCHEMA}.own`
    await other.unsafe(`create table ${table} (id int, c text)`)
    const write = (sql: postgres.Sql, id: number, value: unknown) => sql`insert into ${sql(table)} (id, c) values (${id}, ${value as never}) returning *`
    const read = (sql: postgres.Sql, value: unknown) => sql`select * from ${sql(table)} where c = ${value as never} order by id`
    const steps = async (sql: postgres.Sql, base: number) => {
      const seen: unknown[] = []
      for (let round = 0; round < 2; round++) seen.push(await write(sql, base + round, '7'), await read(sql, '7'))
      await sql.unsafe(`alter table ${table} add column extra text default 'x'`)
      seen.push(await write(sql, base + 2, '7'), await read(sql, '7'))
      await sql.unsafe(`alter table ${table} alter column c type bigint using c::bigint`)
      seen.push(await write(sql, base + 3, 8), await read(sql, 7), await write(sql, base + 4, '9'))
      await sql.unsafe(`alter table ${table} alter column c type jsonb using to_jsonb(c)`)
      seen.push(await write(sql, base + 5, sql.json({ a: 1 })), await write(sql, base + 6, 'text'), await read(sql, 7))
      // Inside a transaction, where an error could not be asked again: changed, used, and the change undone.
      await sql.begin(async (tx) => {
        const inside = tx as unknown as postgres.Sql
        await tx.unsafe(`alter table ${table} alter column c type text using c #>> '{}'`)
        seen.push(await write(inside, base + 7, 'in'), await read(inside, 'in'))
        await tx.savepoint(async (inner) => {
          await inner.unsafe(`alter table ${table} alter column c type varchar(140)[] using array[c]`)
          seen.push(await write(inner as unknown as postgres.Sql, base + 8, ['a']))
          throw new Error('undone')
        }).catch(() => {})
        seen.push(await write(inside, base + 9, 'again'), await read(inside, 'again'))
        throw new Error('undone')
      }).catch(() => {})
      // The column is JSON again.
      seen.push(await write(sql, base + 10, 'after'), await read(sql, 7))
      await sql.unsafe(`alter table ${table} drop column extra; alter table ${table} alter column c type text using c #>> '{}'; delete from ${table}`)
      return seen
    }
    const today = await steps(off, 0)
    expect(today.some((answer) => String(answer).startsWith('ERROR'))).toBe(false)
    expect(await steps(on, 0)).toEqual(today)
  })
})

// A refusal makes the client forget everything only when it shows that what it remembered was out of date. A caller's
// own bad value is refused the same way, and must not cost every other statement its next trip.
it('a bad value forgets nothing but its own statement', async () => {
  const sql = client(true)
  const remembered = (sql.options as unknown as { remembered: { asked: number } }).remembered
  const known = () => Promise.all(Array.from({ length: 50 }, (_, i) => sql.unsafe(`select $1::text as v, $2::int as n /* known ${i} */`, ['x', i])))
  const day = (value: string) => sql.unsafe('select $1::date as d, $2::uuid as u', [value, 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'])
  const whole = (value: string) => sql.unsafe('select $1::int as n, $2::text as t', [value, 'x'])
  await known(); await day('2027-01-02'); await whole('abc').catch(() => {})
  for (let round = 0; round < 3; round++) {
    await expect(day('2027-99-99')).rejects.toMatchObject({ code: '22008' })
    await expect(whole('abc')).rejects.toMatchObject({ code: '22P02' })
    // Inside a transaction too, where nothing is asked again.
    await expect(sql.begin((tx) => tx.unsafe('select $1::date as d, $2::uuid as u', ['2027-99-99', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11']))).rejects.toMatchObject({ code: '22008' })
    const before = remembered.asked
    await known()
    expect(remembered.asked - before).toBe(0)
    await day('2027-01-02')
  }
})

it('what is remembered is bounded', async () => {
  const sql = client(true)
  for (let i = 0; i < 2100; i++) await sql.unsafe(`select $1::text as v /* ${i} */`, ['x'])
  const remembered = (sql.options as unknown as { remembered: { size: number } }).remembered
  expect(remembered.size).toBeLessThanOrEqual(2000)
  expect(remembered.size).toBeGreaterThan(1000)
  await sql.unsafe(`select $1::text as v /* ${'long '.repeat(2000)} */`, ['x'])
  expect(remembered.size).toBeLessThanOrEqual(2000)
})

// Through the server itself, on its own pooled connections and outside any transaction (so not in the sandbox, which is
// one connection in one transaction): a Table gains a column and three of its columns change type, and the very next
// saves and reads are right.
describe('a Table whose columns change type through the server', () => {
  const TABLE = 'One Trip Table'
  let token: string | undefined
  async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const { app } = await import('../src/index')
    if (!token) {
      const login = await app.request('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usr: 'Administrator', pwd: process.env.ADMIN_PASSWORD ?? 'admin' }) })
      token = ((await login.json()) as { token: string }).token
    }
    const answer = await app.request(path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body) })
    if (answer.status >= 300) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`)
    return await answer.json() as T
  }
  async function cleanup() {
    const { sql } = await import('../src/db')
    await sql`delete from column_def where parent = ${TABLE}`
    await sql`delete from table_def where name = ${TABLE}`
    await sql.unsafe('drop table if exists featherbase.one_trip_table')
  }
  beforeAll(cleanup)
  afterAll(cleanup)

  it('every save and read after the change is right, on every connection', async () => {
    const url = `/api/table/${encodeURIComponent(TABLE)}`
    const columns = [{ column_name: 'flag', column_type: 'Check' }, { column_name: 'qty', column_type: 'Int' }, { column_name: 'note', column_type: 'Data' }]
    await call('/api/table_def', 'POST', { name: TABLE, columns })
    const save = (row: Record<string, unknown>) => call<{ row_id: string }>('/api/save_row', 'POST', { table: TABLE, row })
    const first = await save({ flag: true, qty: 3, note: 'short' })
    // Many at once, so that every pooled connection has sent these statements.
    for (let round = 0; round < 3; round++) {
      await Promise.all(Array.from({ length: 8 }, (_, i) => save({ flag: i % 2 === 0, qty: i, note: `warm ${i}` })))
      await Promise.all(Array.from({ length: 8 }, () => call(`${url}/${first.row_id}`)))
    }

    // A column is added by the column editor's route; a type changes the way an app's upgrade changes one.
    await call(`/api/table_def/${encodeURIComponent(TABLE)}`, 'PUT', { columns: [...columns, { column_name: 'added', column_type: 'Data' }] })
    const { changeColumnType } = await import('../src/table-engine')
    for (const [column, to] of [['flag', 'Int'], ['qty', 'Float'], ['note', 'Long Text']]) await changeColumnType(TABLE, column!, to!)

    const long = 'long '.repeat(60)
    const saved = await Promise.all(Array.from({ length: 16 }, (_, i) => save({ flag: 40 + i, qty: i + 0.5, note: long, added: `new ${i}` })))
    const read = await Promise.all(saved.map(({ row_id }) => call<Record<string, unknown>>(`${url}/${row_id}`)))
    expect(read.map(({ flag, qty, note, added }) => ({ flag, qty, note, added })))
      .toEqual(saved.map((_, i) => ({ flag: 40 + i, qty: i + 0.5, note: long, added: `new ${i}` })))
    const before = await call<Record<string, unknown>>(`${url}/${first.row_id}`)
    expect(before).toMatchObject({ flag: 1, qty: 3, note: 'short', added: null })
    const patched = await call<Record<string, unknown>>(`${url}/${first.row_id}`, 'PATCH', { flag: 7, qty: 2.25, added: 'x', updated_at: before.updated_at })
    expect(patched).toMatchObject({ flag: 7, qty: 2.25, note: 'short', added: 'x' })
  })
})
