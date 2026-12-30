// finding-people (#1771), each fenced scenario of its spec step by step: a person found by name by someone who may
// not read the Person Table. Made-up people throughout.
import { afterEach, describe, expect } from 'vitest'
import { rm } from 'node:fs/promises'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { describingApp, said } from '../describing-app'
import { expectRefused, grantRole, makePerson, makeTable, searchLines } from '../fixtures'
import { sql } from '../../src/db'

const scenario = scenarioFor(test, 'finding-people')
const directories: string[] = []
afterEach(async () => {
  said().answer = undefined
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

const find = async (who: TestClient, q: string) =>
  (await who.get<{ people: { row_id: string; label: string }[] }>(`/api/people/pick?q=${encodeURIComponent(q)}`)).people
const priyaRaman = (more: Record<string, unknown> = {}) => makePerson({ full_name: 'Priya Raman', email: 'priya@example.test', ...more })
/** A current employee code on someone's record. */
async function employeeCode(person: string, value: string) {
  await sql`insert into identifier_system (row_id, label, kind, sensitivity, match, enabled) values ('fp-code', 'Made-up code', 'employee-record', 'Normal', 'Off', true) on conflict do nothing`
  await sql`insert into person_identifier (id, person_id, system, value, one_holder, source, recorded_by, valid)
    values (${`pid_${value.toLowerCase().replace(/\W/g, '').padEnd(20, 'a')}`}, ${person}, 'fp-code', ${value}, true, 'test', 'test', daterange('2026-01-01', null))`
}
/** Asha, whose one role reads Tasks and nothing of Person. */
async function ashaReads(admin: TestClient, createUser: CreateUserFn) {
  await makeTable(admin, { name: 'Fp Task', columns: ['title', { column_name: 'lead', column_type: 'Reference', reference_table: 'Person' }] })
  await grantRole(admin, { role: 'Fp Reader', table: 'Fp Task', can_read: true })
  const asha = await createUser({ email: 'asha-fp@example.test', fullName: 'Asha Rao', roles: ['Fp Reader'] })
  await expectRefused(asha.get('/api/table/Person'), 403)
  return asha
}

describe('finding-people', () => {
  scenario('Find a colleague by name', async ({ admin, createUser }, step) => {
    let priya!: string, asha!: TestClient
    const found = () => [{ row_id: priya, label: 'Priya Raman · priya@example.test' }]
    let answer: unknown
    await step('Priya Raman, whose email is priya@example.test', async () => { priya = await priyaRaman() })
    await step("Asha, who may not read people's records", async () => { asha = await ashaReads(admin, createUser) })
    await step('Asha looks for "priya"', async () => { answer = await find(asha, 'priya') })
    await step('she finds "Priya Raman" with priya@example.test', () => expect(answer).toEqual(found()))
    await step('she looks for "priya@exam"', async () => { answer = await find(asha, 'priya@exam') })
    await step('she finds "Priya Raman" with priya@example.test', () => expect(answer).toEqual(found()))
  })

  scenario("Someone who isn't signed in finds nobody", async ({ api }, step) => {
    let asked!: Promise<unknown>
    await step('Priya Raman, whose email is priya@example.test', () => priyaRaman())
    await step('someone who isn\'t signed in looks for "priya"', () => { asked = find(api, 'priya'); asked.catch(() => {}) })
    await step('they are refused', () => expectRefused(asked, 401))
  })

  scenario('Two people called Priya Raman', async ({ admin, createUser }, step) => {
    let cashier!: string, leader!: string, asha!: TestClient
    let answer!: Awaited<ReturnType<typeof find>>
    await step('two people called "Priya Raman", a Cashier at Lakeside and a Team Leader at Hilltop', async () => {
      cashier = await priyaRaman()
      leader = await makePerson({ full_name: 'priya  raman', email: 'priya.r@example.test' })
    })
    await step('codes EMP-1 and EMP-2 on the staff list', async () => {
      await makeTable(admin, { name: 'Fp Store', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
      for (const store of ['Lakeside', 'Hilltop']) await admin.post('/api/save_row', { table: 'Fp Store', row: { row_id: store, title: store } })
      directories.push(await describingApp(admin))
      const job = (person: string, code: string, at: string, store: string) => ({ person, status: 'current', code,
        jobs: [{ job: at, site: { table: 'Fp Store', id: store, name: store } }] })
      const jobs = { [cashier]: job(cashier, 'EMP-1', 'Cashier', 'Lakeside'), [leader]: job(leader, 'EMP-2', 'Team Leader', 'Hilltop') }
      said().answer = (persons) => persons.map((person) => jobs[person])
    })
    await step('Asha, who may not read people\'s records, looks for "priya"', async () => {
      asha = await ashaReads(admin, createUser)
      answer = await find(asha, 'priya')
    })
    await step('she sees "Cashier at Lakeside" beside one, and "Team Leader at Hilltop" beside the other', () => expect(answer).toEqual([
      { row_id: leader, label: 'priya  raman · EMP-2 · Team Leader at Hilltop' },
      { row_id: cashier, label: 'Priya Raman · EMP-1 · Cashier at Lakeside' },
    ]))
  })

  scenario('Share with a colleague found by name', async ({ admin, createUser }, step) => {
    let priya!: string, asha!: TestClient, task!: string
    await step('Priya Raman, whose email is priya@example.test', async () => { priya = await priyaRaman() })
    await step("Asha, who may read people's names but nothing else of their records", async () => {
      await makeTable(admin, { name: 'Fp Task', columns: ['title'] })
      await grantRole(admin, { role: 'Fp Writer', table: 'Fp Task', can_read: true, can_create: true, can_write: true })
      const person = await admin.get<{ columns: { row_id: string; column_name: string }[] }>('/api/table/Table/Person')
      await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'Fp Writer', operation: 'read', column_rule: 'listed',
        columns: [{ target_column: person.columns.find((c) => c.column_name === 'full_name')!.row_id }] } })
      asha = await createUser({ email: 'asha-fp@example.test', fullName: 'Asha Rao', roles: ['Fp Writer'] })
    })
    await step('Asha looks for "priya" and shares her own Task with the person she finds', async () => {
      task = (await asha.post<{ row_id: string }>('/api/save_row', { table: 'Fp Task', row: { title: 'Count shelf 4' } })).row_id
      const [found] = await find(asha, 'priya')
      await asha.post('/api/shares', { table: 'Fp Task', row_id: task, person: found!.row_id, may: 'view' })
    })
    await step('the Task is shared with Priya', async () =>
      expect((await asha.get<{ shares: unknown[] }>(`/api/shares/Fp%20Task/${task}`)).shares).toMatchObject([{ person: priya, name: 'Priya Raman' }]))
  })

  scenario('Someone who has left', async ({ admin, createUser }, step) => {
    let priya!: string, asha!: TestClient, answer: unknown, lead!: string
    await step('a Task led by Priya Raman, who has since been switched off', async () => {
      asha = await ashaReads(admin, createUser)
      priya = await priyaRaman()
      const task = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Fp Task', row: { title: 'Count shelf 4', lead: priya } })
      await sql`update person set enabled = false where row_id = ${priya}`
      lead = String((await asha.get<{ lead: string }>(`/api/table/Fp%20Task/${task.row_id}`)).lead)
    })
    await step('Asha, who may not read people\'s records, looks for "priya"', async () => { answer = await find(asha, 'priya') })
    await step('she finds nobody', () => expect(answer).toEqual([]))
    await step('the Task still shows her "Priya Raman"', async () =>
      expect(await asha.post('/api/people/names', { ids: [lead] })).toEqual({ names: { [priya]: 'Priya Raman' } }))
  })

  scenario('Someone who may read people finds them by code or username', async ({ admin, createUser }, step) => {
    let priya!: string, dev!: string, meena!: TestClient, answer!: unknown
    const line = (more = '') => [{ row_id: priya, label: `Priya Raman · FP-7788${more}` }]
    await step('Priya Raman, whose email is priya@example.test, username is praman and employee code is FP-7788', async () => {
      priya = await priyaRaman({ username: 'praman' })
      await employeeCode(priya, 'FP-7788')
    })
    await step('Dev Pillai, whose employee code is FP-9900', async () => {
      dev = await makePerson({ full_name: 'Dev Pillai', email: 'dev@example.test' })
      await employeeCode(dev, 'FP-9900')
    })
    await step("Meena, who may read Priya's record but not Dev's", async () => {
      await grantRole(admin, { role: 'Fp People', table: 'Person', can_read: true })
      meena = await createUser({ email: 'meena-fp@example.test', fullName: 'Meena Joseph', roles: ['Fp People'] })
      await admin.post('/api/save_row', { table: 'Data Scope', row: { person: meena.user, allow_table: 'Person', for_value: priya } })
    })
    await step('Meena looks for "fp-7788"', async () => { answer = await find(meena, 'fp-7788') })
    await step('she finds Priya Raman, with FP-7788 shown', () => expect(answer).toEqual(line()))
    await step('she looks for "@praman"', async () => { answer = await find(meena, '@praman') })
    await step('she finds Priya Raman, with FP-7788 and @praman shown', () => expect(answer).toEqual(line(' · @praman')))
    await step('she looks for "priya"', async () => { answer = await find(meena, 'priya') })
    await step('she finds Priya Raman with FP-7788 and not @praman', () => expect(answer).toEqual(line()))
    await step('she looks for "fp-9900"', async () => { answer = await find(meena, 'fp-9900') })
    await step('she finds nobody', () => expect(answer).toEqual([]))
    await step('she looks for "dev"', async () => { answer = await find(meena, 'dev') })
    await step('she finds Dev Pillai by name, with FP-9900 shown', () => expect(answer).toEqual([{ row_id: dev, label: 'Dev Pillai · FP-9900' }]))
  })

  scenario('A phone number stays private', async ({ admin, createUser }, step) => {
    let priya!: string, asha!: TestClient, found!: unknown[]
    const learned: string[] = []
    await step('Priya Raman, whose phone, username and employee code are on her record', async () => {
      priya = await priyaRaman({ username: 'fp.handle' })
      await sql`insert into identifier_system (row_id, label, kind, sensitivity, match, enabled) values ('fp-code', 'Made-up code', 'employee-record', 'Normal', 'Off', true)`
      for (const [id, system, value] of [['pid_fpcodeaaaaaaaaaaaaaa', 'fp-code', 'FP-7788'], ['pid_fpphoneaaaaaaaaaaaaa', 'phone', '9000011122']])
        await sql`insert into person_identifier (id, person_id, system, value, one_holder, source, recorded_by, valid)
          values (${id!}, ${priya}, ${system!}, ${value!}, true, 'test', 'test', daterange('2026-01-01', null))`
    })
    await step("Asha, who may not read people's records", async () => { asha = await ashaReads(admin, createUser) })
    await step("Asha looks for Priya's phone, username or employee code", async () => {
      found = (await Promise.all(['9000011122', 'fp.handle', 'FP-7788'].map((q) => find(asha, q)))).flat()
    })
    await step('she finds nobody', () => expect(found).toEqual([]))
    await step("Asha asks for Priya's record, a list of people or a search for \"Priya\"", async () => {
      for (const path of [`/api/table/Person/${priya}`, '/api/table/Person?order_by=username', `/api/people/${priya}/identifiers`]) {
        const res = await asha.fetch(path)
        expect([403, 404], path).toContain(res.status)
        learned.push(await res.text())
      }
      learned.push(JSON.stringify(await searchLines(asha, 'Priya')))
    })
    await step('she learns nothing about her', () => { for (const text of learned) expect(text).not.toMatch(/Priya|priya@|fp\.handle|FP-7788|9000011122/) })
  })

  scenario('A System Manager views as Asha', async ({ admin, createUser }, step) => {
    let priya!: string, asha!: TestClient, manager!: TestClient, theirs: unknown, task!: string
    await step("Asha, who may not read people's records", async () => {
      asha = await ashaReads(admin, createUser)
      priya = await priyaRaman({ username: 'fp.handle' })
      task = (await admin.post<{ row_id: string }>('/api/save_row', { table: 'Fp Task', row: { title: 'Count shelf 4', lead: priya } })).row_id
    })
    await step('a System Manager views as Asha and looks for "priya"', async () => {
      manager = await createUser({ email: 'manager-fp@example.test', roles: ['System Manager'] })
      await manager.post('/api/view_as/start', { person: asha.user })
      theirs = await find(manager, 'priya')
    })
    await step('they find exactly what Asha finds', async () => {
      expect(theirs).toEqual(await find(asha, 'priya'))
      expect(theirs).toEqual([{ row_id: priya, label: 'Priya Raman · priya@example.test' }])
      expect(await find(manager, 'fp.handle')).toEqual([])
    })
    await step("Priya's name is not a link to her record", async () => {
      const people = await manager.post<Record<string, { lead: unknown }>>('/api/row_people', { table: 'Fp Task', rows: [task], columns: ['lead'] })
      expect(people[task]!.lead).toEqual({ id: priya, name: 'Priya Raman', can_open: false })
    })
  })

  scenario('Looking for the short name', async ({ admin, createUser }, step) => {
    let tuli!: string, meena!: TestClient, manager!: TestClient, answer!: unknown[]
    const NAME = 'Tuli (Ashalatha Menon)'
    await step('Ashalatha Menon, whose Display Name is "Tuli"', async () => { tuli = await makePerson({ full_name: 'Ashalatha Menon', email: 'am@example.test', display_name: 'Tuli' }) })
    await step("Meena, who may not read people's records", async () => { meena = await createUser({ email: 'meena-fp2@example.test' }) })
    await step('Meena looks for "tuli" to choose a person, and "menon"', async () => { answer = [await find(meena, 'tuli'), await find(meena, 'menon')] })
    await step('both find "Tuli (Ashalatha Menon)"', () => expect(answer).toEqual([1, 2].map(() => [{ row_id: tuli, label: `${NAME} · am@example.test` }])))
    await step('a System Manager looks for "tuli" in search, in the list of people, in View as, to mention someone and among MotherDuck suggestions for "tuli"', async () => {
      manager = await createUser({ email: 'manager-fp2@example.test', roles: ['System Manager'] })
      const table = await makeTable(admin, { name: 'Fp Job', id_pattern: 'prompt', columns: ['title'], enable_discussion: true })
      await admin.post(table.url, { row_id: 'j1', title: 'Count' })
      await sql`insert into motherduck_account ${sql({ row_id: 'md-t', username: 'tuli', account_status: 'Active', service_account: false, created_by: 'Administrator', updated_by: 'Administrator' })}`
      const hits = (await searchLines(manager, 'tuli')).find((l) => (l as { table?: string; hits?: unknown }).table === 'Person' && 'hits' in l) as { hits: { title: string }[] }
      const viewed = await manager.get<{ name: string }[]>('/api/view_as/people?q=tuli')
      const mention = (await manager.get<{ people: { label: string; mention: string }[] }>(`/api/conversation/${encodeURIComponent('Fp Job')}/j1/people?for=mention&q=tuli`)).people
      const { accounts } = await manager.get<{ accounts: { candidates: { name: string }[] }[] }>('/api/motherduck_accounts/linking')
      const { data } = await manager.get<{ data: Record<string, unknown>[] }>(`/api/table/Person?filters=${encodeURIComponent(JSON.stringify([['full_name', 'like', '%tuli%']]))}&fields=${encodeURIComponent(JSON.stringify(['full_name', 'display_name']))}`)
      answer = [data.map((r) => `${r.display_name} (${r.full_name})`), hits.hits.map((h) => h.title), viewed.map((p) => p.name), mention.map((p) => p.label.split(' · ')[0]), accounts[0]!.candidates.map((s) => s.name)]
      // What is written after the @ stays the Full Name, which is what a mention is looked up by.
      expect(mention.map((p) => p.mention)).toEqual(['[Ashalatha Menon]'])
    })
    await step('each finds "Tuli (Ashalatha Menon)"', () => expect(answer).toEqual([[NAME], [NAME], [NAME], [NAME], [NAME]]))
  })
})

test('an id made of chance letters finds nobody by a part of it, only whole', async ({ admin }) => {
  await sql`insert into person (row_id, full_name, email) values ('psn_abtuliabcdefghjkmnpq', 'Meena Das', 'meena-id@example.test')`
  const people = async (q: string) => ((await searchLines(admin, q)).find((l) => (l as { table?: string }).table === 'Person') as { hits: { title: string }[] } | undefined)?.hits.map((h) => h.title) ?? []
  expect(await people('tuli')).toEqual([])
  expect(await people('psn_abtuliabcdefghjkmnpq')).toEqual(['Meena Das'])
})
