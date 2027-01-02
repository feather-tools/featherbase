// #1961: who may name a ticket's raiser and change it, what naming one by email address does, and that somebody added
// that way is not let in. Everybody here is made up.
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, vi } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test as pgTest } from './pg-test'
import { committedTest } from './pg-test-shared'
import { connectAgent, issueToken } from './agent-driver'
import { googleSignIn, redeemSession } from './google-mock'
import { configureDelegated, configureGoogle } from './identity-fixtures'
import { beginMicrosoftApproval, configureMicrosoft } from './microsoft-mock'
import { makePerson, makeTable } from './fixtures'
import { pinning, Tickets, type Reply, type Ticket } from './tickets-world'
import { canSignInNow, linkIdentity } from '../src/identities'
import { _setDelegatedFetch } from '../src/delegated-login'
import { saveDoc } from '../src/document'
import { executeRuntimeAction, type DeclaredOperations } from '../src/runtime-actions'
import { sql } from '../src/db'

const test = pgTest.extend(pinning)
const realCommits = committedTest.extend(pinning)
afterEach(() => { _setDelegatedFetch(null); vi.unstubAllEnvs() })

const SECRET = 'The vault code is on the blue card'
const MEENA = 'meena@example.test'
/** A Microsoft sign-in asked for as a script would, so a refusal is its own status and not the sign-in page. */
async function microsoftSignIn(api: TestClient, email: string, oid: string) {
  const { callback, cookie } = await beginMicrosoftApproval(api, email, { oid })
  return api.fetch(callback!, { headers: { cookie, accept: 'application/json' } })
}
const NOT_NAMED = /That address cannot be named\. Pick the person by name, or ask an administrator/
const DETAILS = /Only someone who can read this ticket's details may change who raised it/

/** Tickets with Anjali and Colleague (ordinary people), Support and Bala (Tickets Support), and a few more. */
async function world(admin: TestClient, createUser: CreateUserFn) {
  const t = new Tickets(admin, createUser)
  await t.setup()
  for (const name of ['Assigned', 'Ravi', 'Meera', 'Next']) await t.person(name, [])
  const type = async (type_key: string, details_visible_to: string) => {
    const row = await admin.post<any>('/api/save_row', { table: 'tickets.ticket_type', row: { type_key, label: type_key, enabled: true, states: 'Raised\nDoing\nClosed', done_states: 'Closed', details_visible_to } })
    await admin.post('/api/save_row', { table: 'tickets.type_field', row: { ticket_type: row.row_id, field_name: 'raised_for', label: 'Raised for', field_type: 'person' } })
  }
  await type('kept_private', 'private')
  await type('kept_open', 'everyone')
  const raise = (actor: string, extra: Record<string, unknown> = {}, attempt = false) =>
    t.action('create', { title: 'A cupboard is locked', original: SECRET, kind: 'kept_private', details: {}, ...extra }, actor, attempt)
  const change = (actor: string, new_raiser: string, extra: Record<string, unknown> = {}) =>
    t.action('change_raiser', { new_raiser, reason: 'It was asked for by them', ...extra }, actor, true)
  return { t, raise, change }
}
const refusal = (reply: Reply, message: RegExp) => {
  expect([403, 417], JSON.stringify(reply.body)).toContain(reply.status)
  expect(JSON.stringify(reply.body)).toMatch(message)
}
const reads = async (t: Tickets, who: string) => Boolean((await t.open(who)).details)
const opensRow = async (t: Tickets, who: string) => (await t.call(who, `/api/table/tickets.request/${t.ticket.row_id}`, undefined, 'GET')).status === 200
const personAt = async (address: string) => (await sql`select row_id, email, full_name, enabled, created_by from person where lower(email) = lower(${address})`)
const people = async () => Number((await sql`select count(*) as n from person`)[0]!.n)
const all = async () => ({ people: await people(), tickets: Number((await sql`select count(*) as n from tickets.ticket`)[0]!.n) })

describe('raising a ticket for somebody else', () => {
  for (const kind of ['kept_private', 'kept_open', 'generic', 'access'])
    test(`${kind}: an ordinary person names a colleague, who has it from the start; the one who typed it in still reads it`, async ({ admin, createUser }) => {
      const { t, raise } = await world(admin, createUser)
      await raise('Anjali', { kind, raiser: t.ids.Colleague })
      expect(t.ticket.owner).toBe(t.ids.Colleague)
      expect((await t.read('queue', {}, 'Colleague')).tickets.filter((row: Ticket) => row.owner === t.ids.Colleague).map((row: Ticket) => row.row_id)).toEqual([t.ticket.row_id])
      expect((await t.open('Colleague')).details.original).toBe(SECRET)
      expect((await t.open('Anjali')).details.original).toBe(SECRET)
      // Meera, who had no part in it, reads it only where everybody does.
      expect(await reads(t, 'Meera')).toBe(kind === 'kept_open')
      // Both names are in the history both of them read.
      for (const who of ['Anjali', 'Colleague']) {
        const seen = await t.open(who)
        const [event] = (seen.privateEvents ?? seen.moveHistory).filter((e: any) => e.operation === 'raise_on_behalf')
        expect([event.by, JSON.parse(event.text)]).toEqual([t.ids.Anjali, { raiser: t.ids.Colleague }])
        expect(seen.names).toMatchObject({ [t.ids.Anjali]: 'Anjali', [t.ids.Colleague]: 'Colleague' })
      }
    })

  test('whoever typed it in reads it and no more: the raiser\'s and support\'s steps are not theirs', async ({ admin, createUser }) => {
    const { t, raise } = await world(admin, createUser)
    await raise('Anjali', { raiser: t.ids.Colleague })
    refusal(await t.action('edit', { original: 'Mine again' }, 'Anjali', true), /Not authorized/)
    refusal(await t.action('resolve', { reason: 'x' }, 'Anjali', true), /Not authorized/)
    const [share] = await sql`select read, write from share where share_table = 'tickets.request' and share_name = ${t.ticket.row_id} and person = ${t.ids.Anjali}`
    expect(share).toEqual({ read: true, write: false })
    // Still so after support assigns it and hands it on.
    await t.action('edit', { assigned_to: t.ids.Assigned }, 'Support')
    await t.action('hand_over', { to: t.ids.Bala }, 'Support')
    expect([await reads(t, 'Anjali'), await reads(t, 'Assigned')]).toEqual([true, false])
  })
})

describe('who may change the raiser of a private ticket', () => {
  /** A private ticket Anjali typed in for Colleague, assigned, raised for Ravi, shared with Meera. */
  async function shared(admin: TestClient, createUser: CreateUserFn) {
    const w = await world(admin, createUser)
    const { t } = w
    await t.person('Manager', ['System Manager'])
    await w.raise('Anjali', { raiser: t.ids.Colleague, details: { raised_for: t.ids.Ravi } })
    await t.action('edit', { assigned_to: t.ids.Assigned }, 'Support')
    await t.action('start', {}, 'Assigned')
    expect((await t.call('Colleague', '/api/shares', { table: 'tickets.request', row_id: t.ticket.row_id, person: t.ids.Meera, may: 'view' })).status).toBe(201)
    return w
  }

  for (const [who, why] of [['Colleague', 'its raiser'], ['Anjali', 'whoever typed it in'], ['Assigned', 'its assignee'], ['Ravi', 'the person it is raised for'],
    ['Meera', 'somebody it is shared with'], ['Support', 'support'], ['Manager', 'a System Manager, who reads every row']])
    test(`${why} may; the new raiser then reads it, its moves and the change`, async ({ admin, createUser }) => {
      const { t, change } = await shared(admin, createUser)
      expect((await t.open(who)).may_change_raiser).toBe(true)
      expect((await change(who, t.ids.Next)).body.result?.ticket?.owner).toBe(t.ids.Next)
      const seen = await t.open('Next')
      expect(seen.details.original).toBe(SECRET)
      expect(seen.moveHistory.map((e: any) => e.operation)).toEqual(['raise_on_behalf', 'start', 'change_raiser'])
      const { old_raiser, new_raiser, reason } = JSON.parse(seen.moveHistory.at(-1).text)
      expect([old_raiser, new_raiser, reason, seen.moveHistory.at(-1).by]).toEqual([t.ids.Colleague, t.ids.Next, 'It was asked for by them', t.ids[who]])
      // Who still reads it: whoever typed it in, its assignee, who it is raised for, who it is shared with. Not the old raiser.
      for (const [name, may] of [['Anjali', true], ['Assigned', true], ['Ravi', true], ['Meera', true], ['Support', true], ['Colleague', false]] as const)
        expect([name, await reads(t, name), await opensRow(t, name)]).toEqual([name, may, may])
      // The moves too: the old raiser opens none of them, not even by its id.
      expect((await t.open('Anjali')).moveHistory).toHaveLength(3)
      expect((await t.open('Colleague')).moveHistory).toBeUndefined()
      const [start] = await sql`select row_id from tickets.event where ticket = ${t.ticket.row_id} and operation = 'start'`
      expect((await t.call('Colleague', `/api/table/tickets.event/${start!.row_id}`, undefined, 'GET')).status).toBe(403)
    })

  test('somebody who sees only the title may not, on the screen, through the API or through MCP; nothing changes and nobody is added', async ({ admin, createUser }) => {
    const { t, change, raise } = await world(admin, createUser)
    await raise('Anjali')
    const before = await all()
    const seen = await t.open('Meera')
    expect([seen.ticket.title, seen.may_change_raiser]).toEqual(['A cupboard is locked', undefined])
    for (const whom of [t.ids.Meera, t.ids.Next, MEENA]) refusal(await change('Meera', whom), DETAILS)
    const agent = await connectAgent(await issueToken(t.people.Meera!))
    const told = await agent.call('run_app_action', { app: 'tickets', action: 'change_raiser', idempotency_key: 'title-only',
      payload: { ...t.revision(), new_raiser: t.ids.Meera, reason: 'Let me see' } })
    expect([told.isError, JSON.stringify(told.content)]).toEqual([true, expect.stringMatching(DETAILS)])
    expect((await t.open('Anjali')).ticket).toMatchObject({ owner: t.ids.Anjali, updated_at: t.ticket.updated_at })
    expect([await reads(t, 'Meera'), await opensRow(t, 'Meera')]).toEqual([false, false])
    expect(await all()).toEqual(before)
  })

  test('the platform refuses to hand the request over for somebody who cannot read it, whatever the app asks', async ({ admin, createUser }) => {
    const { t, raise } = await world(admin, createUser)
    await raise('Anjali')
    const app = (tables: string[], handler: (ctx: any) => unknown): (() => DeclaredOperations) => () => ({ entryTable: 'tickets.ticket', tables,
      handlers: new Map([['change_raiser', handler], ['note', handler]]), operations: new Map(['change_raiser', 'note'].map(name => [name, { declaration: { policy: { kind: 'table' }, authorization: { kind: 'generic' } } }])) } as never)
    const run = (action: string, who: string, handler: (ctx: any) => unknown) =>
      executeRuntimeAction('tickets', action, { idempotencyKey: randomUUID(), payload: {} }, t.ids[who]!, app(['tickets.request', 'tickets.event', 'tickets.ticket'], handler))
    const give = (ctx: any) => ctx.documents.handOver('tickets.request', t.ticket.row_id, t.ids.Meera).then(() => ({}))
    const refusedBy = { type: 'PermissionError' }
    await expect(run('change_raiser', 'Meera', give)).rejects.toMatchObject(refusedBy)
    // Its own raiser may, in the action that names a raiser and in no other.
    await expect(run('note', 'Anjali', give)).rejects.toMatchObject(refusedBy)
    // And only the request: no other row of Tickets, nor who reads another ticket's history.
    await expect(run('change_raiser', 'Anjali', ctx => ctx.documents.handOver('tickets.ticket', t.ticket.row_id, t.ids.Meera))).rejects.toMatchObject(refusedBy)
    const first = t.ticket
    await raise('Next', { raiser: t.ids.Colleague })
    const [other] = await sql`select row_id from tickets.event where ticket = ${t.ticket.row_id}`
    await expect(run('change_raiser', 'Anjali', async ctx => {
      await ctx.documents.handOver('tickets.request', first.row_id, t.ids.Meera)
      await ctx.documents.setReaders('tickets.event', other!.row_id, [t.ids.Anjali])
    })).rejects.toMatchObject(refusedBy)
    const owner = async () => (await sql`select created_by from tickets.request where row_id = ${first.row_id}`)[0]!.created_by
    expect(await owner()).toBe(t.ids.Anjali)
    // Finding or adding a person is those actions' alone too.
    for (const [action, who] of [['note', 'Support'], ['note', 'Anjali']] as const)
      await expect(run(action, who, ctx => ctx.people.findOrAdd(MEENA))).rejects.toMatchObject(refusedBy)
    // An action that adds somebody and does not say for which ticket adds nobody.
    await expect(run('change_raiser', 'Anjali', ctx => ctx.people.findOrAdd(MEENA))).rejects.toThrow(/without saying for which ticket/)
    expect(await personAt(MEENA)).toHaveLength(0)
    // The same call, for the one person and the one action it is for.
    await run('change_raiser', 'Anjali', ctx => ctx.documents.handOver('tickets.request', first.row_id, t.ids.Meera).then(() => ({})))
    expect(await owner()).toBe(t.ids.Meera)
  })

  test('on a type open to everyone, everyone may', async ({ admin, createUser }) => {
    const { t, change, raise } = await world(admin, createUser)
    await raise('Anjali', { kind: 'kept_open' })
    expect((await t.open('Meera')).may_change_raiser).toBe(true)
    expect((await change('Meera', t.ids.Next)).body.result.ticket.owner).toBe(t.ids.Next)
  })

  test('an access request keeps who verified it and who approves it', async ({ admin, createUser }) => {
    const { t, change } = await world(admin, createUser)
    await t.access()
    await t.verified()
    const before = await t.open('Support')
    expect((await change('Anjali', t.ids.Colleague)).status).toBe(200)
    const after = await t.open('Support')
    expect([after.ticket.ticket_state, after.verification]).toEqual(['Awaiting approval', before.verification])
    refusal(await t.action('decide', { decision: 'approved' }, 'Karthik', true), /Only a configured approver/)
    await t.action('decide', { decision: 'approved' }, 'Bala')
  })
})

describe('an email address names the raiser', () => {
  test('one nobody has adds a person: that address, the name, no roles, who added them and for which ticket', async ({ admin, createUser }) => {
    const { t, raise } = await world(admin, createUser)
    const before = await people()
    await raise('Anjali', { raiser: `  ${MEENA} `, raiser_name: '  Meena \n Das ' })
    const [meena, ...rest] = await personAt(MEENA)
    expect(rest).toEqual([])
    expect(await people()).toBe(before + 1)
    expect(meena).toEqual({ row_id: t.ticket.owner, email: MEENA, full_name: 'Meena Das', enabled: true, created_by: t.ids.Anjali })
    expect(await sql`select role from has_role where parent = ${meena!.row_id}`).toEqual([])
    const [event] = (await t.open('Anjali')).moveHistory
    expect([event.operation, JSON.parse(event.text)]).toEqual(['raise_on_behalf', { raiser: meena!.row_id, added: true }])
    expect((await t.open('Anjali')).names[meena!.row_id]).toBe('Meena Das')
    const activity = await admin.get<any>(`/api/activity/Person/${meena!.row_id}`)
    const entry = activity.versions.find((v: any) => v.data.reason)
    expect([entry.author_name, entry.data.reason]).toEqual(['Anjali', { about: 'adding this person', why: 'They raised a ticket', ticket: t.ticket.row_id, ticket_opens: true }])
  })

  test('a later change takes an address too, and says so', async ({ admin, createUser }) => {
    const { t, change, raise } = await world(admin, createUser)
    await raise('Anjali')
    expect((await change('Anjali', MEENA, { new_raiser_name: 'Meena' })).status).toBe(200)
    const [meena] = await personAt(MEENA)
    expect([t.ticket.owner, meena!.full_name]).toEqual([meena!.row_id, 'Meena'])
    expect(JSON.parse((await t.open('Anjali')).moveHistory.at(-1).text)).toEqual({ old_raiser: t.ids.Anjali, new_raiser: meena!.row_id, reason: 'It was asked for by them', added: true })
  })

  test('without a name, or with an address for a name, they are called by the part before the @', async ({ admin, createUser }) => {
    const { raise } = await world(admin, createUser)
    await raise('Anjali', { raiser: MEENA })
    await raise('Anjali', { raiser: 'ravi.k@example.test', raiser_name: 'ravi.k@example.test' })
    expect([(await personAt(MEENA))[0]!.full_name, (await personAt('ravi.k@example.test'))[0]!.full_name]).toEqual(['meena', 'ravi.k'])
  })

  test('a known address, in any capitals, is that person: nobody is added and nothing about them changes', async ({ admin, createUser }) => {
    const { t, change, raise } = await world(admin, createUser)
    const before = await people()
    const person = async () => (await sql`select * from person where row_id = ${t.ids.Colleague}`)[0]
    const was = await person()
    await raise('Anjali', { raiser: 'COLLEAGUE@People.Example.Test', raiser_name: 'Another Name' })
    expect(t.ticket.owner).toBe(t.ids.Colleague)
    refusal(await change('Anjali', 'Colleague@people.example.test'), /already the raiser/)
    expect([await people(), await person()]).toEqual([before, was])
    // Your own address is you: an ordinary ticket.
    await raise('Anjali', { raiser: 'Anjali@people.example.test' })
    expect([t.ticket.owner, (await t.open('Anjali')).moveHistory]).toEqual([t.ids.Anjali, []])
  })

  test('somebody the people search does not offer is refused, all in the same words, and nothing is made', async ({ admin, createUser }) => {
    const { t, change, raise } = await world(admin, createUser)
    await sql`update person set enabled = false where row_id = ${t.ids.Ravi}`
    await sql`update person set enabled = false, replaced_by = ${t.ids.Next} where row_id = ${t.ids.Meera}`
    await sql`update person set retired_at = now() where row_id = ${t.ids.Shiva}`
    // Somebody whose Google account has an address their Person does not: naming them by it is not for anyone to learn.
    await linkIdentity(await makePerson({ full_name: 'Private Address' }), { method: 'google', subject: 'g-private', email: 'private@example.test' }, 'Administrator')
    const before = await all()
    const said = new Set<string>()
    for (const address of ['ravi@people.example.test', 'meera@people.example.test', 'Shiva@people.example.test', 'private@example.test']) {
      const reply = await raise('Anjali', { raiser: address }, true)
      refusal(reply, NOT_NAMED)
      said.add(JSON.stringify(reply.body))
    }
    expect(said.size).toBe(1)
    expect(await all()).toEqual(before)
    await raise('Anjali')
    refusal(await change('Anjali', 'ravi@people.example.test'), NOT_NAMED)
    expect((await t.open('Anjali')).ticket.owner).toBe(t.ids.Anjali)
  })

  test('a placeholder, something that is no address, a name too long and a service account are refused', async ({ admin, createUser }) => {
    const { raise } = await world(admin, createUser)
    const account = await admin.post<{ row_id: string }>('/api/service_accounts', { label: 'svc-loader' })
    const before = await all()
    for (const [given, why] of [[{ raiser: 'nobody@staff.invalid' }, /cannot receive mail/], [{ raiser: 'meena@example' }, /not an email address/], [{ raiser: 'two words@example.test' }, /not an email address/],
      [{ raiser: `<${MEENA}>` }, /not an email address/], [{ raiser: 'mee\u200bna@example.test' }, /not an email address/],
      [{ raiser: `${'m'.repeat(140)}@example.test` }, /not an email address/], [{ raiser: MEENA, raiser_name: 'M'.repeat(141) }, /at most 140/], [{ raiser: account.row_id }, /enabled person/]] as const)
      refusal(await raise('Anjali', given, true), why)
    expect(await all()).toEqual(before)
  })

  test('nobody is added when the ticket is not saved', async ({ admin, createUser }) => {
    const { t, change, raise } = await world(admin, createUser)
    const before = await all()
    refusal(await raise('Anjali', { raiser: MEENA, title: '' }, true), /Public summary is required/)
    refusal(await raise('Anjali', { raiser: MEENA, kind: 'no_such_type' }, true), /valid ticket kind/)
    expect(await all()).toEqual(before)
    await raise('Anjali')
    refusal(await change('Anjali', MEENA, { reason: ' ' }), /Reason is required/)
    refusal(await t.action('change_raiser', { new_raiser: MEENA, reason: 'x', updated_at: '2020-01-01T00:00:00.000Z' }, 'Anjali', true), /reload/)
    expect(await personAt(MEENA)).toEqual([])
  })

  test('an assistant on MCP raises for an address as its person does, and is told what it does', async ({ admin, createUser }) => {
    const { t } = await world(admin, createUser)
    const agent = await connectAgent(await issueToken(t.people.Anjali!))
    const { apps } = await agent.ok<any>('list_app_actions', { app: 'tickets' })
    const said = Object.fromEntries(apps[0].actions.map((a: any) => [a.name, a]))
    for (const name of ['create', 'change_raiser']) {
      expect(said[name].description).toBeTruthy()
      expect(JSON.stringify(said[name])).not.toContain('System Manager')
    }
    expect([said.create.input.raiser, said.change_raiser.input.new_raiser].every((words: string) => words.includes('email address'))).toBe(true)
    const { result } = await agent.ok<any>('run_app_action', { app: 'tickets', action: 'create', idempotency_key: 'one',
      payload: { title: 'The lift is slow', original: 'From an email', raiser: MEENA, raiser_name: 'Meena' } })
    const [meena] = await personAt(MEENA)
    expect([result.ticket.owner, meena!.created_by]).toEqual([meena!.row_id, t.ids.Anjali])
  })

  test('an automation that cannot search everybody is not told which addresses are free; one holding System Manager adds', async ({ admin, createUser }) => {
    const { t, raise } = await world(admin, createUser)
    const account = await admin.post<{ row_id: string }>('/api/service_accounts', { label: 'svc-plain-loader' })
    const { token } = await admin.post<{ token: string }>('/api/access_tokens', { label: 'plain', owner: account.row_id })
    const plain = async (raiser: string) => {
      const res = await admin.fetch('/api/app_actions/tickets/create', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ idempotencyKey: randomUUID(), payload: { title: 'x', original: 'x', raiser } }) })
      return { status: res.status, body: await res.json() }
    }
    const [free, known] = [await plain(MEENA), await plain('colleague@people.example.test')]
    refusal(free, NOT_NAMED)
    expect(known).toEqual(free)
    await t.agent()
    await raise('Agent', { raiser: MEENA })
    expect((await personAt(MEENA))[0]!.created_by).toBe(t.ids.Agent)
  })

  realCommits('two tickets for one new address at the same moment add one person', async ({ admin, createUser }) => {
    const { t } = await world(admin, createUser)
    const raise = (who: string, raiser: string) => t.call(who, '/api/app_actions/tickets/create', { idempotencyKey: randomUUID(), payload: { title: `For Meena, by ${who}`, original: 'x', raiser } })
    const replies = await Promise.all([raise('Anjali', MEENA), raise('Colleague', 'Meena@Example.Test'), raise('Next', MEENA)])
    expect(replies.map(r => r.status), JSON.stringify(replies.map(r => r.body))).toEqual([200, 200, 200])
    const found = await personAt(MEENA)
    expect(found).toHaveLength(1)
    expect(new Set(replies.map(r => r.body.result.ticket.owner))).toEqual(new Set([found[0]!.row_id]))
  })
})

describe('being added is not being let in', () => {
  /** Meena, added with Anjali's ticket. */
  async function added(admin: TestClient, createUser: CreateUserFn) {
    const { t, raise } = await world(admin, createUser)
    await raise('Anjali', { raiser: MEENA, raiser_name: 'Meena' })
    return { t, meena: t.ticket.owner, ticket: t.ticket.row_id }
  }
  /** No way in of any kind, linked, invited or expected, and nobody else made. */
  async function notLetIn(meena: string, before: number) {
    expect(await people()).toBe(before)
    expect(await canSignInNow(meena)).toBe(false)
    expect(await sql`select 1 from sign_in_identity where person_id = ${meena}`).toHaveLength(0)
    expect(await sql`select 1 from person_credential where person_id = ${meena}`).toHaveLength(0)
    expect((await sql`select expects_google_sign_in as g, expects_microsoft_sign_in as m from person where row_id = ${meena}`)[0]).toEqual({ g: false, m: false })
    expect(await sql`select 1 from activity_log where "user" = ${meena} and operation = 'login'`).toHaveLength(0)
  }

  for (const [new_person, allowed] of [['create_if_email_domain_allowed', 'example.test'], ['create', ''], ['refuse', 'example.test']]) {
    test(`Google, set to ${new_person}: refused, and not linked by the address`, async ({ admin, createUser, api }) => {
      const { meena } = await added(admin, createUser)
      await configureGoogle({ new_person, allowed_email_domains: allowed })
      const before = await people()
      const res = await googleSignIn(api, 'Meena@example.test', { subject: 'g-meena', hd: 'example.test' })
      expect([res.status, res.headers.getSetCookie().some(c => c.startsWith('sid=') && c.length > 60)]).toEqual([401, false])
      await notLetIn(meena, before)
      // The setting is what would have let them in: somebody whose address nobody has.
      if (new_person !== 'refuse') expect((await googleSignIn(api, 'fresh@example.test', { subject: 'g-fresh', hd: 'example.test' })).status).toBe(302)
    })
    test(`Microsoft, set to ${new_person}: refused, and not linked by the address`, async ({ admin, createUser, api }) => {
      const { meena } = await added(admin, createUser)
      await configureMicrosoft({ new_person, allowed_email_domains: allowed, enabled: true })
      const before = await people()
      const res = await microsoftSignIn(api, MEENA, '5f1e2d3c-4b5a-4968-8776-655443322110')
      expect(res.status).toBe(401)
      await notLetIn(meena, before)
      if (new_person !== 'refuse') expect((await microsoftSignIn(api, 'fresh@example.test', '5f1e2d3c-4b5a-4968-8776-655443322111')).status).toBe(302)
    })
  }

  test('a password: none works, and asking to reset it sends nothing', async ({ admin, createUser, api }) => {
    const { meena } = await added(admin, createUser)
    const before = await people()
    for (const pwd of ['', 'password', MEENA]) expect((await api.fetch('/api/login', { method: 'POST', body: JSON.stringify({ usr: MEENA, pwd }) })).status).toBeGreaterThanOrEqual(400)
    expect(await (await api.fetch('/api/reset_password_request', { method: 'POST', body: JSON.stringify({ usr: MEENA }) })).json()).toEqual({ ok: true })
    expect([await sql`select 1 from email_sink where lower(mail_to) = ${MEENA}`, await sql`select 1 from password_reset where "user" = ${meena}`]).toEqual([[], []])
    await notLetIn(meena, before)
  })

  describe('StyleHR', () => {
    const staff = (api: TestClient, usr: string) => api.fetch('/api/login/delegated', { method: 'POST', body: JSON.stringify({ usr, pwd: 'Made-Up-Pass!', method: 'stylehr' }) })
    /** StyleHR, which says yes to everybody, and a staff list where Meena signs in as `id`. */
    async function hr(admin: TestClient, rule: string, id: string) {
      await configureDelegated()
      await makeTable(admin, { name: 'Crew List', columns: ['crew_name', 'crew_no', 'hr_record', 'crew_state', { column_name: 'login', column_type: 'Reference', reference_table: 'Person' }] })
      await sql`update sign_in_method set new_person = ${rule}, settings = ${sql.json({ roster: { table: 'Crew List', sign_in_id_column: 'crew_no', record_number_column: 'hr_record', person_column: 'login',
        name_column: 'crew_name', status_column: 'crew_state', current_status: 'Working', provider_record_key: 'employee_id', identifiers: {} } } as never)} where row_id = 'stylehr'`
      await saveDoc('Crew List', { crew_name: 'Meena', crew_no: id, hr_record: '7001', crew_state: 'Working' }, 'Administrator', 'insert')
      const asked: unknown[] = []
      _setDelegatedFetch((async () => { asked.push(1); return Response.json({ access: 'opaque', employee_id: 7001 }) }) as typeof fetch)
      return asked
    }

    for (const rule of ['refuse', 'create_if_on_roster'])
      test(`set to ${rule}: the address opens nothing, on the staff list or not`, async ({ admin, createUser, api }) => {
        const { meena } = await added(admin, createUser)
        const asked = await hr(admin, rule, MEENA)
        const before = await people()
        for (const typed of [MEENA, 'MEENA@example.test']) expect((await staff(api, typed)).status).toBe(401)
        // Nor is the HR system asked whether a password for it is right.
        expect(asked).toEqual([])
        await notLetIn(meena, before)
        if (rule === 'create_if_on_roster')
          expect((await sql`select operation from activity_log where operation like 'first_sign_in_held %'`).map(r => String(r.operation))[0]).toMatch(/ address_held_elsewhere$/)
      })

    test('a member of staff with an ID of their own is let in as themself, never as the person added', async ({ admin, createUser, api }) => {
      const { meena } = await added(admin, createUser)
      await hr(admin, 'create_if_on_roster', 'TT-1001')
      const before = await people()
      const res = await staff(api, 'TT-1001')
      expect(res.status).toBe(200)
      expect((await res.json() as any).user.row_id).not.toBe(meena)
      await notLetIn(meena, before + 1)
    })
  })

  test('once an administrator lets them, they find the ticket in their own list', async ({ admin, createUser, api }) => {
    const { t, meena, ticket } = await added(admin, createUser)
    await configureGoogle({ new_person: 'refuse', allowed_email_domains: 'example.test' })
    const row = await admin.get<any>(`/api/table/Person/${meena}`)
    await admin.post('/api/save_row', { table: 'Person', row: { row_id: meena, updated_at: row.updated_at, expects_google_sign_in: true } })
    const session = await redeemSession(api, await googleSignIn(api, MEENA, { subject: 'g-meena', hd: 'example.test' }))
    expect(session.user.row_id).toBe(meena)
    const headers = { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' }
    const ask = async (name: string, payload: object) => (await (await t.admin.fetch(`/api/app_reads/tickets/${name}`, { method: 'POST', headers, body: JSON.stringify({ payload }) })).json() as any).result.answer
    expect((await ask('queue', {})).tickets.filter((each: Ticket) => each.owner === meena).map((each: Ticket) => each.row_id)).toEqual([ticket])
    expect((await ask('detail', { row_id: ticket })).details.original).toBe(SECRET)
  })
})
