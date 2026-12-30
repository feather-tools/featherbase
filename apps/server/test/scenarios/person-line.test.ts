// person-line (#1810), each fenced scenario of its spec the server answers, step by step: a person reads the same
// wherever they are described. Made-up people throughout.
import { afterEach, describe, expect, vi } from 'vitest'
import { rm } from 'node:fs/promises'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { personLine, type NamedPerson, type PersonLabel } from 'shared'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { describingApp, said } from '../describing-app'
import { grantRole, makePerson, makeTable, searchLines } from '../fixtures'
import { sql } from '../../src/db'
import { personLabels } from '../../src/person-labels'
import { createServiceAccount } from '../../src/service-accounts'

const scenario = scenarioFor(test, 'person-line')
const directories: string[] = []
afterEach(async () => {
  said().answer = undefined
  said().delay = undefined
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

const labels = async (who: TestClient, q: string) =>
  (await who.get<{ people: { label: string }[] }>(`/api/people/pick?q=${encodeURIComponent(q)}`)).people.map((p) => p.label)

/** The code the HR system keeps for a person. */
async function hrCode(person: string, value: string) {
  await sql`insert into identifier_system (row_id, label, kind, sensitivity, match, enabled) values ('ln-code', 'Made-up HR code', 'employee-record', 'Normal', 'Off', true) on conflict do nothing`
  await sql`insert into person_identifier (id, person_id, system, value, one_holder, source, recorded_by, valid)
    values (${`pid_ln${value.toLowerCase().replace(/\W/g, '').padEnd(18, 'a')}`}, ${person}, 'ln-code', ${value}, true, 'test', 'test', daterange('2026-01-01', null))`
}

type OnStaff = { code: string | null; status?: 'current' | 'left'; site?: boolean }
/** The app that describes people, its staff list and one store; anyone not on the list is from outside. */
async function staffApp(admin: TestClient, staff: Record<string, OnStaff>) {
  const list = await makeTable(admin, { name: 'Ln Staff', id_pattern: 'hash', title_column: 'full_name', person_column: 'person', search_columns: ['staff_code'],
    columns: ['staff_code', 'full_name', { column_name: 'person', column_type: 'Reference', reference_table: 'Person' }] })
  const store = await makeTable(admin, { name: 'Ln Store', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  await admin.post(store.url, { row_id: 'lk', title: 'Lakeside' })
  for (const [person, { code }] of Object.entries(staff)) await admin.post(list.url, { staff_code: code, full_name: 'On the list', person })
  directories.push(await describingApp(admin))
  said().answer = (persons) => persons.map((person) => {
    const on = staff[person]
    return on ? { person, status: on.status ?? 'current', code: on.code, jobs: on.status === 'left' ? [] : [{ job: 'Staff', ...(on.site === false ? {} : { site: { table: 'Ln Store', id: 'lk', name: 'the app says' } }) }] }
      : { person, status: 'none' }
  })
}
const systemManager = (createUser: CreateUserFn) => createUser({ email: 'manager-ln@example.test', roles: ['System Manager'] })
const arunPrakash = () => makePerson({ full_name: 'Arun Prakash', email: 'arun@example.test' })

describe('person-line', () => {
  scenario('The same line while choosing, once linked and in search', async ({ admin, createUser }, step) => {
    const line = 'Arun Prakash · KL-RR-0001 · Staff at Lakeside'
    let arun!: string, manager!: TestClient, answer: unknown
    type Linking = { username: string; person: { name: string; label?: PersonLabel } | null; candidates: { name: string; label?: PersonLabel }[] }
    let accounts!: Record<string, Linking>
    await step('Arun Prakash, code KL-RR-0001 on the staff list, who is Staff at Lakeside', async () => {
      arun = await arunPrakash()
      await staffApp(admin, { [arun]: { code: 'KL-RR-0001' } })
    })
    await step('two MotherDuck accounts, "arun" not linked to anyone and "arun_p" linked to him', async () => {
      for (const [id, username, person] of [['md-1', 'arun', null], ['md-2', 'arun_p', arun]] as const)
        await sql`insert into motherduck_account ${sql({ row_id: id, username, person, account_status: 'Active', service_account: false, created_by: 'Administrator', updated_by: 'Administrator' })}`
    })
    await step('a System Manager looks for "arun" to choose a person', async () => {
      manager = await systemManager(createUser)
      answer = await labels(manager, 'arun')
    })
    await step('he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"', () => expect(answer).toEqual([line]))
    await step('they open Link MotherDuck Accounts', async () => {
      accounts = Object.fromEntries((await manager.get<{ accounts: Linking[] }>('/api/motherduck_accounts/linking')).accounts.map((a) => [a.username, a]))
    })
    await step('"arun" suggests "Arun Prakash · KL-RR-0001 · Staff at Lakeside"', () => expect(accounts.arun!.candidates.map((s) => personLine(s.name, s.label))).toEqual([line]))
    await step('"arun_p" is linked to "Arun Prakash · KL-RR-0001 · Staff at Lakeside"', () =>
      expect(personLine(accounts.arun_p!.person!.name, accounts.arun_p!.person!.label)).toBe(line))
    await step('they search for "arun"', async () => {
      const people = (await searchLines(manager, 'arun')).find((l) => (l as { table?: string; hits?: unknown }).table === 'Person' && 'hits' in l) as { hits: { title: string; person?: PersonLabel }[] }
      answer = people.hits.map((h) => personLine(h.title, h.person))
    })
    await step('he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"', () => expect(answer).toEqual([line]))
  })

  scenario('A store somebody has never heard of', async ({ admin, createUser }, step) => {
    let arun!: string, answer!: string[]
    await step('Arun Prakash, code KL-RR-0001 on the staff list, who is Staff at Lakeside', async () => { arun = await arunPrakash(); await staffApp(admin, { [arun]: { code: 'KL-RR-0001' } }) })
    await step(/^the staff app says which columns hold/, async () => {
      // The town is a record of its own, which reads by its name.
      const town = await makeTable(admin, { name: 'Ln Town', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
      await admin.post(town.url, { row_id: 't1', title: 'Kochi' })
      const store = await makeTable(admin, { name: 'Ln Shop', id_pattern: 'prompt', title_column: 'title', columns: ['title', 'short', { column_name: 'town', column_type: 'Reference', reference_table: 'Ln Town' }] })
      await admin.post(store.url, { row_id: 'lk', title: 'Lakeside', short: 'LKS', town: 't1' })
      said().answer = (persons) => persons.map((person) => (person === arun
        ? { person, status: 'current', code: 'KL-RR-0001', jobs: [{ job: 'Staff', site: { table: 'Ln Shop', id: 'lk', name: 'the app says', code_column: 'short', town_column: 'town' } }] } : { person, status: 'none' }))
    })
    await step(/^someone who may read neither/, async () => { answer = await labels(await createUser({ email: 'asha-ln9@example.test' }), 'arun') })
    await step('he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside (LKS), Kochi"', () => expect(answer).toEqual(['Arun Prakash · KL-RR-0001 · Staff at Lakeside (LKS), Kochi']))
    await step(/^an automation that may not read the stores/, async () => {
      const robot = await createServiceAccount('svc-ln9', ['All'], 'Administrator')
      await grantRole(admin, { role: 'All', table: 'Person', can_read: true })
      const label = (await personLabels([arun], robot.row_id)).get(arun)
      expect(label).toBeDefined()
      expect([label!.place, label!.place_code, label!.town]).toEqual([undefined, undefined, undefined])
    })
  })

  scenario('Everyone signed in reads the same line', async ({ admin, api, createUser }, step) => {
    const line = 'Arun Prakash · KL-RR-0001 · Staff at Lakeside'
    let arun!: string, both!: TestClient[], answer!: unknown[], asked = 0
    const named = async (who: TestClient) => (await who.post<{ people: Record<string, NamedPerson> }>('/api/people/labels', { ids: [arun] })).people[arun]!
    await step('Arun Prakash, code KL-RR-0001 on the staff list, who is Staff at Lakeside', async () => {
      arun = await arunPrakash()
      await staffApp(admin, { [arun]: { code: 'KL-RR-0001' } })
      const answered = said().answer!
      said().answer = (persons) => { asked++; return answered(persons) }
    })
    await step("Asha, a cashier, and Kavya, a Consultant, who may read neither people's records nor the staff list nor the stores", async () => {
      both = [await createUser({ email: 'asha-ln6@example.test' }), await createUser({ email: 'kavya-ln6@example.test' })]
      await sql`update person set external_label = 'Consultant' where row_id = ${both[1]!.user!}`
      for (const who of both) for (const table of ['Person', 'Ln Staff', 'Ln Store']) expect((await who.fetch(`/api/table/${encodeURIComponent(table)}`)).status).toBe(403)
    })
    await step('each of them looks for "arun", and opens a record that names him', async () => {
      answer = []
      for (const who of both) { const him = await named(who); answer.push([await labels(who, 'arun'), personLine(him.name, him.label), him]) }
    })
    await step('he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside" both times, to both', () =>
      expect(answer.map((one) => (one as unknown[]).slice(0, 2))).toEqual([[[line], line], [[line], line]]))
    await step('his name is not a link, and nothing else about him is told', async () => {
      for (const one of answer as unknown[][])
        expect(one[2]).toEqual({ id: arun, name: 'Arun Prakash', can_open: false, label: { standing: 'current', code: 'KL-RR-0001', role: 'Staff', place: 'Lakeside' } })
      for (const who of both) expect([403, 404]).toContain((await who.fetch(`/api/table/Person/${arun}`)).status)
    })
    await step('they look for "KL-RR-0001"', async () => { answer = [await labels(both[0]!, 'KL-RR-0001'), await labels(both[1]!, 'KL-RR-0001')] })
    await step('they find nobody', () => expect(answer).toEqual([[], []]))
    await step("someone who isn't signed in asks who he is", async () => {
      answer = [(await api.fetch('/api/people/labels', { method: 'POST', body: JSON.stringify({ ids: [arun] }) })).status, (await personLabels([arun], 'Guest')).size]
    })
    await step('they are refused', () => expect(answer).toEqual([401, 0]))
    // A page of many asks the app that describes people once.
    const many: string[] = []
    for (let i = 0; i < 40; i++) many.push(await makePerson({ full_name: `Many Person ${i}` }))
    asked = 0
    const { people } = await both[0]!.post<{ people: Record<string, NamedPerson> }>('/api/people/labels', { ids: [arun, ...many] })
    expect([Object.keys(people).length, asked]).toEqual([41, 1])
  })

  scenario('Someone who has left, and two who read the same', async ({ admin, createUser }, step) => {
    let manager!: TestClient, answer: unknown, anu!: string, chosen!: (...ids: string[]) => Promise<string[][]>
    const staff: Record<string, OnStaff> = {}
    await step('Hari Nair, code KL-RR-0009 on the staff list, who has left', async () => {
      staff[await makePerson({ full_name: 'Hari Nair', email: 'hari@example.test' })] = { code: 'KL-RR-0009', status: 'left' }
    })
    await step('two people called "Anu Das", both Staff at Lakeside with no code', async () => {
      for (const n of [2, 1]) staff[anu = await makePerson({ full_name: 'Anu Das', email: `anu.${n}@example.test` })] = { code: null }
      await staffApp(admin, staff)
    })
    await step('a System Manager looks for "hari"', async () => {
      manager = await systemManager(createUser)
      answer = await labels(manager, 'hari')
    })
    await step('he reads "Hari Nair · Former Staff · KL-RR-0009"', () => expect(answer).toEqual(['Hari Nair · Former Staff · KL-RR-0009']))
    await step('they look for "anu"', async () => { answer = await labels(manager, 'anu') })
    await step('one reads "Anu Das · Staff at Lakeside · anu.1@example.test", and the other the same with anu.2@example.test', () =>
      expect(answer).toEqual([1, 2].map((n) => `Anu Das · Staff at Lakeside · anu.${n}@example.test`)))
    await step('the first is chosen on a record', async () => {
      const asha = await createUser({ email: 'asha-ln5@example.test' })
      chosen = async (...ids) => {
        const read = async (who: TestClient) => {
          const { people } = await who.post<{ people: Record<string, NamedPerson> }>('/api/people/labels', { ids })
          return ids.map((id) => personLine(people[id]!.name, people[id]!.label))
        }
        return [await read(manager), await read(asha)]
      }
    })
    const [hari, second] = Object.keys(staff) as [string, string]
    await step(`the record says "Anu Das · Staff at Lakeside" to the System Manager and to someone who may not read people's records`, async () => {
      const line = ['Anu Das · Staff at Lakeside', 'Hari Nair · Former Staff · KL-RR-0009']
      expect(await chosen(anu, hari)).toEqual([line, line])
    })
    let both!: string[][]
    await step('both are chosen on it', async () => { both = await chosen(anu, second) })
    await step('the System Manager reads each with their email, and the other reads neither email', () =>
      expect(both).toEqual([[1, 2].map((n) => `Anu Das · Staff at Lakeside · anu.${n}@example.test`), [1, 2].map(() => 'Anu Das · Staff at Lakeside')]))
  })

  scenario('Only the names are known', async ({ admin, createUser }, step) => {
    const who: Record<string, TestClient> = {}
    let manager!: TestClient, reader!: TestClient, answer: unknown
    const say = (name: string) => who[name]!.post('/api/save_row', { table: 'Comment', row: { ref_table: 'Ln Job', ref_name: 'j1', content: 'Done' } })
    const read = async (viewer: TestClient) => {
      const { comments, people } = await viewer.get<{ comments: { created_by: string; author_name: string }[]; people: Record<string, { label?: PersonLabel }> }>('/api/activity/Ln%20Job/j1')
      return comments.map((c) => personLine(c.author_name, people[c.created_by]?.label))
    }
    await step('no app that describes people, Farah Ali, and two people called "Anu Das"', async () => {
      const table = await makeTable(admin, { name: 'Ln Job', id_pattern: 'prompt', title_column: 'title', columns: ['title'], enable_discussion: true })
      await admin.post(table.url, { row_id: 'j1', title: 'Count shelf 4' })
      await grantRole(admin, { role: 'Ln Worker', table: ['Ln Job', 'Comment'], can_read: true, can_create: true, can_write: true })
      for (const [email, fullName] of [['farah.a', 'Farah Ali'], ['anu.1', 'Anu Das'], ['anu.2', 'Anu Das']] as const)
        who[email] = await createUser({ email: `${email}@example.test`, fullName, roles: ['Ln Worker'] })
      reader = await createUser({ email: 'asha-ln7@example.test', roles: ['Ln Worker'] })
      manager = await systemManager(createUser)
    })
    await step('Farah and one Anu comment on a Task', async () => { await say('farah.a'); await say('anu.1') })
    await step('a System Manager reads the comments by "Farah Ali" and "Anu Das"', async () => expect(await read(manager)).toEqual(['Farah Ali', 'Anu Das']))
    await step('the other Anu comments too', async () => { await say('anu.2') })
    await step('the System Manager reads "Anu Das · anu.1@example.test" and "Anu Das · anu.2@example.test"', async () => {
      expect(await read(manager)).toEqual(['Farah Ali', 'Anu Das · anu.1@example.test', 'Anu Das · anu.2@example.test'])
    })
    await step("someone who may not read people's records reads names alone", async () => expect(await read(reader)).toEqual(['Farah Ali', 'Anu Das', 'Anu Das']))
    await step('the System Manager looks for "farah" to choose a person', async () => { answer = await labels(manager, 'farah') })
    await step('she reads "Farah Ali · farah.a@example.test"', () => expect(answer).toEqual(['Farah Ali · farah.a@example.test']))
  })

  scenario('Two codes for one person', async ({ admin, createUser }, step) => {
    let meena!: TestClient, dev!: TestClient, answer: unknown
    await step('Arun Prakash, whose code is KL-RR-0001 on the staff list and RR-0001 in the HR system', async () => {
      const arun = await arunPrakash()
      await staffApp(admin, { [arun]: { code: 'KL-RR-0001', site: false } })
      await hrCode(arun, 'RR-0001')
    })
    await step('Meena, who may read people and the staff list', async () => {
      await grantRole(admin, { role: 'Ln People', table: 'Person', can_read: true })
      await grantRole(admin, { role: 'Ln Staff Reader', table: 'Ln Staff', can_read: true })
      meena = await createUser({ email: 'meena-ln@example.test', roles: ['Ln People', 'Ln Staff Reader'] })
    })
    await step('Dev, who may read people but not the staff list', async () => { dev = await createUser({ email: 'dev-ln@example.test', roles: ['Ln People'] }) })
    await step('Meena looks for "arun"', async () => { answer = await labels(meena, 'arun') })
    await step('he reads "Arun Prakash · KL-RR-0001 · Staff"', () => expect(answer).toEqual(['Arun Prakash · KL-RR-0001 · Staff']))
    await step('Meena looks for "RR-0001"', async () => { answer = [await labels(meena, 'RR-0001'), await labels(meena, 'KL-RR')] })
    await step('he reads "Arun Prakash · KL-RR-0001 · Staff"', () => expect(answer).toEqual([['Arun Prakash · KL-RR-0001 · Staff'], ['Arun Prakash · KL-RR-0001 · Staff']]))
    await step('Dev looks for "arun"', async () => { answer = await labels(dev, 'arun') })
    await step('he reads "Arun Prakash · KL-RR-0001 · Staff"', () => expect(answer).toEqual(['Arun Prakash · KL-RR-0001 · Staff']))
    await step('Dev looks for "KL-RR"', async () => { answer = await labels(dev, 'KL-RR') })
    await step('he finds nobody', () => expect(answer).toEqual([]))
    await step("the HR system's codes are hidden", async () => { await sql`update identifier_system set sensitivity = 'Restricted, hidden' where row_id = 'ln-code'` })
    await step('Meena looks for "arun" and he reads "Arun Prakash · Staff"', async () => {
      expect(await labels(meena, 'arun')).toEqual(['Arun Prakash · Staff'])
      for (const who of [meena, admin]) expect(await labels(who, 'KL-RR')).toEqual([])
    })
  })

  scenario('A consultant and a vendor', async ({ admin, createUser }, step) => {
    let manager!: TestClient, answer: unknown
    await step('Kavya Iyer, a Consultant, Omar Shaikh, a Vendor, and Nila Das, none of them on the staff list', async () => {
      await makePerson({ full_name: 'Kavya Iyer', email: 'kavya@example.test', external_label: 'Consultant' })
      await makePerson({ full_name: 'Omar Shaikh', email: 'omar@example.test', external_label: 'Vendor' })
      await makePerson({ full_name: 'Nila Das', email: 'nila@example.test' })
      await staffApp(admin, {})
    })
    await step('a System Manager looks for each of them', async () => {
      manager = await systemManager(createUser)
      answer = [await labels(manager, 'kavya'), await labels(manager, 'omar'), await labels(manager, 'nila das')]
    })
    await step('they read "Kavya Iyer · Consultant", "Omar Shaikh · Vendor" and "Nila Das · External"', () =>
      expect(answer).toEqual([['Kavya Iyer · Consultant'], ['Omar Shaikh · Vendor'], ['Nila Das · External']]))
    await step('the app that describes people cannot answer', () => { said().answer = () => { throw new Error('down') } })
    await step('they read "Kavya Iyer · Consultant", "Omar Shaikh · Vendor" and "Nila Das · nila@example.test"', async () =>
      expect([await labels(manager, 'kavya'), await labels(manager, 'omar'), await labels(manager, 'nila das')]).toEqual([['Kavya Iyer · Consultant'], ['Omar Shaikh · Vendor'], ['Nila Das · nila@example.test']]))
  })

  scenario('Someone from a company in the same group', async ({ admin, createUser }, step) => {
    let farah!: TestClient, manager!: TestClient, answer: unknown, before: unknown
    const may = async () => [(await farah.get<{ roles: string[] }>('/api/whoami')).roles, (await farah.fetch('/api/table/Person')).status]
    await step('Farah Sheikh, not on the staff list, Managing Director at Lakeside Fashions and labelled Group Company', async () => {
      farah = await createUser({ email: 'farah@example.test', fullName: 'Farah Sheikh' })
      before = await may()
      await admin.post('/api/save_row', { table: 'Person', row: { ...(await admin.get<object>(`/api/table/Person/${farah.user}`)), external_label: 'Group Company', external_position: 'Managing Director', external_company: 'Lakeside Fashions' } })
      await staffApp(admin, {})
    })
    await step('a System Manager looks for "farah"', async () => {
      manager = await systemManager(createUser)
      answer = await labels(manager, 'farah')
    })
    await step('she reads "Farah Sheikh · Managing Director at Lakeside Fashions · Group Company"', () =>
      expect(answer).toEqual(['Farah Sheikh · Managing Director at Lakeside Fashions · Group Company']))
    await step('she may do nothing she could not do before', async () => expect(await may()).toEqual(before))
    await step('the app that describes people cannot answer, and her label is taken off', async () => {
      said().answer = () => { throw new Error('down') }
      await sql`update person set external_label = null where row_id = ${farah.user!}`
    })
    await step('she reads "Farah Sheikh · Managing Director at Lakeside Fashions"', async () =>
      expect(await labels(manager, 'farah')).toEqual(['Farah Sheikh · Managing Director at Lakeside Fashions']))
    await step("someone who may not read people's records looks for \"farah\"", async () => {
      answer = await labels(await createUser({ email: 'asha-ln2@example.test' }), 'farah')
    })
    await step('she reads "Farah Sheikh · Managing Director at Lakeside Fashions" to them too', () => expect(answer).toEqual(['Farah Sheikh · Managing Director at Lakeside Fashions']))
    await step('Farah joins the staff as a Buyer at Lakeside, code KL-RR-0012', () => {
      said().answer = (persons) => persons.map((person) => (person === farah.user
        ? { person, status: 'current', code: 'KL-RR-0012', jobs: [{ job: 'Buyer', site: { table: 'Ln Store', id: 'lk', name: 'Lakeside' } }] } : { person, status: 'none' }))
    })
    await step('she reads "Farah Sheikh · KL-RR-0012 · Buyer at Lakeside"', async () =>
      // The staff list's row holds the code, so whoever may read everything may read it.
      expect(await labels(manager, 'farah')).toEqual(['Farah Sheikh · KL-RR-0012 · Buyer at Lakeside']))
  })

  scenario('Asha is known by her short name', async ({ admin, createUser }, step) => {
    let asha!: TestClient, manager!: TestClient, task!: { url: string }, comment!: string
    await step('Ashalatha Menon, code KL-RR-0021, a Cashier at Lakeside, whose Display Name is "Asha"', async () => {
      asha = await createUser({ email: 'asha-ln3@example.test', fullName: 'Ashalatha Menon', roles: ['System Manager'] })
      await sql`update person set display_name = ' Asha ' where row_id = ${asha.user!}`
      await staffApp(admin, { [asha.user!]: { code: 'KL-RR-0021' } })
      const answer = said().answer!
      said().answer = (persons) => (answer(persons) as { jobs?: { job: string }[] }[]).map((p) => ({ ...p, ...(p.jobs ? { jobs: p.jobs.map((j) => ({ ...j, job: 'Cashier' })) } : {}) }))
    })
    await step('Dev Pillai, whose Display Name is "dev  pillai"', () => makePerson({ full_name: 'Dev Pillai', display_name: 'dev  pillai' }))
    await step('a System Manager looks for each of them', async () => { manager = await systemManager(createUser) })
    await step('they read "Asha (Ashalatha Menon) · KL-RR-0021 · Cashier at Lakeside" and "Dev Pillai"', async () => {
      expect(await labels(manager, 'menon')).toEqual(['Asha (Ashalatha Menon) · KL-RR-0021 · Cashier at Lakeside'])
      expect((await labels(manager, 'dev pillai')).map((l) => l.split(' · ')[0])).toEqual(['Dev Pillai'])
    })
    await step('Asha comments on a record', async () => {
      task = await makeTable(admin, { name: 'Ln Task', id_pattern: 'prompt', title_column: 'title', columns: ['title'], enable_discussion: true })
      await admin.post(task.url, { row_id: 't1', title: 'Count shelf 4' })
      comment = (await asha.post<{ row_id: string }>('/api/save_row', { table: 'Comment', row: { ref_table: 'Ln Task', ref_name: 't1', content: 'Done' } })).row_id
    })
    await step('the comment is by "Asha (Ashalatha Menon)"', async () => {
      const { comments } = await manager.get<{ comments: { row_id: string; author_name: string }[] }>(`/api/activity/${encodeURIComponent('Ln Task')}/t1`)
      expect(comments.find((c) => c.row_id === comment)?.author_name).toBe('Asha (Ashalatha Menon)')
    })
    await step('her Full Name is saved again as "Ashalatha K Menon"', async () => {
      const { updated_at } = await admin.get<{ updated_at: string }>(`/api/table/Person/${asha.user}`)
      await admin.post('/api/save_row', { table: 'Person', row: { row_id: asha.user, updated_at, full_name: 'Ashalatha K Menon' } })
    })
    await step('she reads "Asha (Ashalatha K Menon) · KL-RR-0021 · Cashier at Lakeside"', async () =>
      expect(await labels(manager, 'asha')).toEqual(['Asha (Ashalatha K Menon) · KL-RR-0021 · Cashier at Lakeside']))
  })

  scenario('Full Name is not theirs to change', async ({ admin, createUser }, step) => {
    let asha!: string, meena!: TestClient, row!: Record<string, unknown>
    await step('Ashalatha Menon, whose Display Name is "Asha"', async () => { asha = await makePerson({ full_name: 'Ashalatha Menon', email: 'asha-ln4@example.test', display_name: 'Asha' }) })
    await step('Meena, who may read Full Name and email in Person and change only the username', async () => {
      await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Ln Names' } })
      for (const [operation, columns] of [['read', ['full_name', 'email', 'username']], ['update', ['username']]] as const) {
        const [grant] = await sql`insert into permission ${sql({ row_id: `ln-names-${operation}`, role: 'Ln Names', ref_table: 'Person', operation, scope_mode: 'all', column_rule: 'listed' })} returning row_id`
        for (const c of columns)
          await sql`insert into featherbase.permission_column (row_id, parent, parenttype, parentfield, target_column)
            select ${`ln-${operation}-${c}`}, ${String(grant!.row_id)}, 'Permission', 'columns', row_id from column_def where parent = 'Person' and column_name = ${c}`
      }
      meena = await createUser({ email: 'meena-ln4@example.test', roles: ['Ln Names'] })
    })
    await step("Meena opens Ashalatha's record", async () => { row = await meena.get(`/api/table/Person/${asha}`) })
    await step('she reads the Display Name "Asha"', () => expect(row).toMatchObject({ full_name: 'Ashalatha Menon', display_name: 'Asha' }))
    let refused!: Response
    await step('she changes the Display Name', async () => {
      const save = (more: object) => meena.fetch('/api/save_row', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: 'Person', row: { row_id: asha, updated_at: row.updated_at, ...more } }) })
      refused = await save({ display_name: 'Ash' })
    })
    await step('she is refused', async () => {
      expect(refused.status).toBe(403)
      expect((await sql`select display_name from person where row_id = ${asha}`)[0]!.display_name).toBe('Asha')
    })
  })

  scenario('The staff app is late', async ({ admin, createUser }, step) => {
    let arun!: string, manager!: TestClient, outsider!: TestClient, answer: unknown, took = 0
    // Each late answer ends inside this test's own transaction, and is out of the way of the next request.
    const late = async () => { await new Promise((done) => setTimeout(done, 2100)); said() }
    await step('Arun Prakash, whose code is KL-RR-0001 on the staff list and RR-0001 in the HR system', async () => {
      arun = await arunPrakash()
      await staffApp(admin, { [arun]: { code: 'KL-RR-0001' } })
      await hrCode(arun, 'RR-0001')
      manager = await systemManager(createUser)
      await labels(manager, 'arun')
    })
    await step('the app that describes people takes 2 seconds to answer', () => { said().delay = 2000 })
    await step('a System Manager looks for "arun"', async () => {
      const from = Date.now()
      answer = await labels(manager, 'arun')
      took = Date.now() - from
    })
    await step('he reads "Arun Prakash · RR-0001" in less than 1 second', async () => {
      expect(answer).toEqual(['Arun Prakash · RR-0001'])
      expect(took).toBeLessThan(1000)
      await late()
    })
    const seen = async (who: TestClient) => {
      const { people } = await who.post<{ people: Record<string, { name: string; label?: PersonLabel }> }>('/api/people/labels', { ids: [arun] })
      return personLine(people[arun]!.name, people[arun]!.label)
    }
    await step('to someone who may not read people\'s records he reads "Arun Prakash"', async () => {
      outsider = await createUser({ email: 'outsider-ln@example.test' })
      expect(await seen(outsider)).toBe('Arun Prakash')
      await late()
    })
    await step('the app fails instead', () => { said().delay = undefined; said().answer = () => { throw new Error('down') } })
    await step('he still reads "Arun Prakash" to them, and "Arun Prakash · RR-0001" to the System Manager', async () => {
      expect([await seen(outsider), await seen(manager)]).toEqual(['Arun Prakash', 'Arun Prakash · RR-0001'])
    })
    await step('the app is turned off', async () => {
      said().answer = (persons) => persons.map((person) => ({ person, status: 'current', code: 'KL-RR-0001' }))
      expect(await seen(outsider)).toBe('Arun Prakash · KL-RR-0001')
      expect((await admin.fetch('/api/set_app_enabled', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'barproof', enabled: false }) })).status).toBe(200)
    })
    await step('he reads the same to both as when it fails', async () => {
      expect([await seen(outsider), await seen(manager)]).toEqual(['Arun Prakash', 'Arun Prakash · RR-0001'])
    })
  })

  scenario("One answer for a page's requests", async ({ admin, createUser }, step) => {
    let arun!: string, manager!: TestClient, outsider!: TestClient, asked = 0
    const seen = async (who: TestClient) => {
      const { people } = await who.post<{ people: Record<string, { name: string; label?: PersonLabel }> }>('/api/people/labels', { ids: [arun] })
      return people[arun]!.label
    }
    await step('Arun Prakash, whose code is KL-RR-0001 on the staff list, and a HR system that keeps the same code', async () => {
      arun = await arunPrakash()
      await staffApp(admin, { [arun]: { code: 'KL-RR-0001' } })
      await hrCode(arun, 'RR-0001')
      const answer = said().answer!
      said().answer = (persons) => { asked++; return answer(persons) }
      manager = await systemManager(createUser)
      outsider = await createUser({ email: 'outsider-ln@example.test' })
    })
    const line = { standing: 'current', code: 'KL-RR-0001', role: 'Staff', place: 'Lakeside' }
    await step("a System Manager and someone who may not read people's records look at him within 10 seconds", async () => {
      expect(await seen(manager)).toEqual({ ...line, email: 'arun@example.test' })
      expect(await seen(outsider)).toEqual(line)
    })
    await step('the app that describes people was asked once, and each reads what they may see', () => expect(asked).toBe(1))
    await step("the HR system's codes are hidden", async () => { await sql`update identifier_system set sensitivity = 'Restricted, hidden' where row_id = 'ln-code'` })
    await step('the next look shows no code, and the app is not asked again', async () => {
      const { code: _, ...rest } = line
      expect(await seen(outsider)).toEqual(rest)
      expect(asked).toBe(1)
    })
    const clock = vi.spyOn(performance, 'now')
    await step('10 seconds have passed', () => { const now = performance.now(); clock.mockImplementation(() => now + 10_001) })
    await step('the app is asked again', async () => {
      try { await seen(outsider) } finally { clock.mockRestore() }
      expect(asked).toBe(2)
    })
  })

  scenario('A failure is not kept', async ({ admin, createUser }, step) => {
    let manager!: TestClient, down = true
    await step('Arun Prakash, code KL-RR-0001 on the staff list, and a staff app that fails', async () => {
      const arun = await arunPrakash()
      await staffApp(admin, { [arun]: { code: 'KL-RR-0001' } })
      const answer = said().answer!
      said().answer = (persons) => { if (down) throw new Error('down'); return answer(persons) }
      manager = await systemManager(createUser)
    })
    let answer: unknown
    await step('a System Manager looks for "arun" to choose a person', async () => { answer = await labels(manager, 'arun') })
    await step('he reads "Arun Prakash · arun@example.test"', () => expect(answer).toEqual(['Arun Prakash · arun@example.test']))
    await step('the app answers again', () => { down = false })
    await step('the next look reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"', async () =>
      expect(await labels(manager, 'arun')).toEqual(['Arun Prakash · KL-RR-0001 · Staff at Lakeside']))
  })

  test('with no app describing people, a label shows and nobody is called external; a built-in account never is', async ({ admin }) => {
    const kavya = await makePerson({ full_name: 'Kavya Iyer', email: 'kavya@example.test', external_label: 'Consultant' })
    const line = async (id: string) => {
      const { people } = await admin.post<{ people: Record<string, NamedPerson> }>('/api/people/labels', { ids: [id] })
      return personLine(people[id]!.name, { ...people[id]!.label, email: undefined })
    }
    expect([await line(kavya), await line('Administrator')]).toEqual(['Kavya Iyer · Consultant', 'Administrator'])
    await staffApp(admin, {})
    expect([await line(kavya), await line('Administrator')]).toEqual(['Kavya Iyer · Consultant', 'Administrator'])
    expect(await admin.get('/api/people/Administrator/standing')).toMatchObject({ status: 'unknown' })
  })

  test('two who share a Full Name need no email once a Display Name tells them apart', async ({ admin }) => {
    const [one, two] = [await makePerson({ full_name: 'Anu Das', email: 'anu.1@example.test' }), await makePerson({ full_name: 'Anu Das', email: 'anu.2@example.test', display_name: 'Annie' })]
    await staffApp(admin, { [one]: { code: null }, [two]: { code: null } })
    const { people } = await admin.post<{ people: Record<string, NamedPerson> }>('/api/people/labels', { ids: [one, two] })
    expect([one, two].map((id) => personLine(people[id]!.name, people[id]!.label))).toEqual(['Anu Das · Staff at Lakeside', 'Annie (Anu Das) · Staff at Lakeside'])
  })
})
