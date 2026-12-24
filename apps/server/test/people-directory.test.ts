import { afterEach, describe, expect } from 'vitest'
import { rm } from 'node:fs/promises'
import { test } from './pg-test'
import { sql } from '../src/db'
import { enabledPeople, personByEmail, pickPeople, principalNames } from '../src/people-directory'
import { callerDocuments } from '../src/runtime-actions'
import { describingApp, said } from './describing-app'
import { expectRefused, expectStatus, grantRole, makePerson, makeTable } from './fixtures'

// The people directory (#1771): names and email addresses for anyone signed in, and nothing more. Its scenarios are in
// scenarios/finding-people.test.ts.
const directories: string[] = []
afterEach(async () => {
  said().answer = undefined
  said().delay = undefined
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

describe('the people directory', () => {
  test('naming nobody answers with no names', async () => {
    expect(await principalNames([], 'Administrator')).toEqual({})
  })

  test('someone switched off, retired, merged away or built in is neither offered nor found by address', async ({ createUser }) => {
    const viewer = (await createUser({ roles: [] })).user!
    const ids: string[] = []
    for (const [i, gone] of [{ enabled: false }, { retired_at: new Date() }, { enabled: false, replaced_by: viewer }, { built_in: true }].entries()) {
      const id = await makePerson({ full_name: `Gone Person ${i}`, email: `gone-${i}@example.test` })
      await sql`update person set ${sql(gone)} where row_id = ${id}`
      ids.push(id)
      expect(await personByEmail(`gone-${i}@example.test`, viewer), JSON.stringify(gone)).toBeNull()
    }
    expect(await pickPeople('gone person', viewer)).toEqual([])
    expect(await enabledPeople([...ids, viewer], viewer)).toEqual([viewer])
    // Their names stay on what names them.
    expect(Object.values(await principalNames(ids, viewer))).toEqual([0, 1, 2, 3].map((i) => `Gone Person ${i}`))
  })

  test("an automation finds and names people only where it may read Person, and someone who isn't signed in never does", async ({ admin }) => {
    const person = await makePerson({ full_name: 'Findable', email: 'findable@example.test' })
    const account = (await admin.post<{ row_id: string }>('/api/service_accounts', { label: 'svc-finder' })).row_id
    const asks = async (who: string) => [(await pickPeople('findable', who)).length, await enabledPeople([person], who),
      await personByEmail('FINDABLE@example.test', who), (await principalNames([person], who))[person]]
    expect(await asks(account)).toEqual([0, [], null, null])
    expect(await asks('Guest')).toEqual([0, [], null, null])
    await grantRole(admin, { table: 'Person', role: 'People Automation', can_read: true })
    await admin.post(`/api/service_accounts/${account}/roles`, { roles: ['People Automation'] })
    expect(await asks(account)).toEqual([1, [person], person, 'Findable'])
    // One kept to certain people keeps to them.
    await admin.post('/api/save_row', { table: 'Data Scope', row: { service_account: account, allow_table: 'Person', for_value: await makePerson({ full_name: 'Someone Else' }) } })
    expect(await asks(account)).toEqual([0, [], null, null])
  })

  test('a username or an employee code finds someone only for a viewer who may read it, in every search', async ({ admin, createUser }) => {
    await makeTable(admin, { name: 'Pd Coded', title_column: 'title', columns: ['title'] })
    await grantRole(admin, { role: 'Pd Coder', table: ['Pd Coded', 'Comment'], can_read: true, can_create: true })
    const coded = (await createUser({ email: 'pd-kala@example.test', fullName: 'Kala Coded', roles: ['Pd Coder'] })).user!
    await makePerson({ full_name: 'Kala Coded', email: 'pd-kala-2@example.test' })
    await sql`update person set username = 'zzhandle' where row_id = ${coded}`
    await sql`insert into identifier_system (row_id, label, kind, sensitivity, match, enabled) values ('pd-code', 'Made-up code', 'employee-record', 'Normal', 'Off', true)`
    await sql`insert into person_identifier (id, person_id, system, value, one_holder, source, recorded_by, valid)
      values ('pid_pdcodeaaaaaaaaaaaaaa', ${coded}, 'pd-code', 'PD-5501', true, 'test', 'test', daterange('2026-01-01', null))`
    const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Pd Coded', row: { title: 'Count shelf 4' } })
    const [fullName] = await sql`select row_id from column_def where parent = 'Person' and column_name = 'full_name'`
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Pd Only Names' } })
    await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'Pd Only Names', operation: 'read', column_rule: 'listed', columns: [{ target_column: fullName!.row_id }] } })
    await grantRole(admin, { role: 'Pd People', table: 'Person', can_read: true })
    const [reader, names, none] = [await createUser({ roles: ['Pd Coder', 'Pd People'] }), await createUser({ roles: ['Pd Coder', 'Pd Only Names'] }), await createUser({ roles: ['Pd Coder'] })]
    const searches = ['/api/people/pick?', `/api/conversation/Pd%20Coded/${row_id}/people?for=mention&`, `/api/conversation/Pd%20Coded/${row_id}/people?`]
    const labels = async (who: typeof reader, q: string) => Promise.all(searches.map(async (path) =>
      (await who.get<{ people: { label: string }[] }>(`${path}q=${q}`)).people.map((p) => p.label)))
    const all = (label: string) => searches.map(() => [label])
    const nobody = searches.map(() => [])

    expect(await labels(reader, 'pd-55')).toEqual(all('Kala Coded · PD-5501'))
    expect(await labels(reader, 'zzhand')).toEqual(all('Kala Coded · PD-5501 · @zzhandle'))
    // The username is a column; the code goes with the row.
    expect(await labels(names, 'zzhand')).toEqual(nobody)
    expect(await labels(names, 'pd-55')).toEqual(all('Kala Coded · PD-5501'))
    for (const q of ['pd-55', 'zzhand']) expect(await labels(none, q), q).toEqual(nobody)
    // By name, whoever may read them is told their code; someone who may not, the email, and nothing that differs for it (#1810).
    const told = async (who: typeof reader) => (await who.get<{ people: { label: string }[] }>(`${searches[1]}q=kala`)).people.map((p) => p.label)
    for (const who of [reader, names]) expect(await told(who)).toEqual(['Kala Coded · pd-kala-2@example.test', 'Kala Coded · PD-5501'])
    expect(await told(none)).toEqual(['Kala Coded · pd-kala-2@example.test', 'Kala Coded · pd-kala@example.test'])

    // A code kept to those who may read restricted values stays with them.
    await sql`update identifier_system set sensitivity = 'Restricted' where row_id = 'pd-code'`
    expect(await labels(reader, 'pd-55')).toEqual(nobody)
    expect((await labels(admin, 'pd-55'))[0]).toEqual(['Kala Coded · PD-5501'])
    // One that is hidden finds nobody, for an administrator too.
    await sql`update identifier_system set sensitivity = 'Restricted, hidden' where row_id = 'pd-code'`
    expect(await labels(admin, 'pd-55')).toEqual(nobody)
  })

  test('a right to read a column only of the people one added stays with those people', async ({ admin, createUser }) => {
    const columns = await admin.get<{ columns: { row_id: string; column_name: string }[] }>('/api/table/Table/Person')
    const listed = (...names: string[]) => columns.columns.filter((c) => names.includes(c.column_name)).map((c) => ({ target_column: c.row_id }))
    const read = (role: string, scope_mode: string, ...names: string[]) => admin.post('/api/save_row', { table: 'Permission', row: {
      ref_table: 'Person', role, operation: 'read', scope_mode, column_rule: 'listed', columns: listed(...names) } })
    for (const role of ['Pd Own Handles', 'Pd Own Names']) await admin.post('/api/save_row', { table: 'Role', row: { row_id: role } })
    await read('Pd Own Handles', 'all', 'full_name')
    await read('Pd Own Handles', 'creator', 'username')
    await read('Pd Own Names', 'all', 'username')
    await read('Pd Own Names', 'creator', 'full_name', 'email')
    const viewer = (await createUser({ roles: ['Pd Own Handles'] })).user!
    const [mine] = [await makePerson({ full_name: 'Mine Person', username: 'zzmine' }), await makePerson({ full_name: 'Other Person', username: 'zzother' })]
    await sql`update person set created_by = ${viewer} where row_id = ${mine}`
    expect(await pickPeople('zz', viewer)).toEqual([{ row_id: mine, label: 'Mine Person · @zzmine' }])
    const account = (await admin.post<{ row_id: string }>('/api/service_accounts', { label: 'svc-own-names' })).row_id
    await admin.post(`/api/service_accounts/${account}/roles`, { roles: ['Pd Own Names'] })
    expect(await pickPeople('person', account)).toEqual([])
  })

  test('a search answers a short list, whatever it is asked for', async ({ createUser }) => {
    const viewer = await createUser({ roles: [] })
    await sql`insert into person (row_id, full_name, email, enabled, created_by, updated_by)
      select 'psn_many' || lpad(i::text, 16, 'a'), 'Many Person ' || i, 'many' || i || '@example.test', true, 'Administrator', 'Administrator' from generate_series(1, 60) i`
    const count = async (ask: string) => (await viewer.get<{ people: unknown[] }>(`/api/people/pick?q=many${ask}`)).people.length
    expect([await count(''), await count('&limit=100000'), await count('&limit=-1'), await count('&limit=x')]).toEqual([10, 20, 1, 10])
  })

  test('namesakes are told apart by email alone where the app that describes people is late or says they have left', async ({ admin, createUser }) => {
    const viewer = (await createUser({ roles: [] })).user!
    await makePerson({ full_name: 'Twin Person', email: 'twin-1@example.test' })
    await makePerson({ full_name: 'Twin Person', email: 'twin-2@example.test' })
    directories.push(await describingApp(admin))
    const labels = async () => (await pickPeople('twin', viewer)).map((p) => p.label)
    said().answer = (persons) => persons.map((person) => ({ person, status: 'left', jobs: [{ job: 'Cashier' }] }))
    expect(await labels()).toEqual(['Twin Person · twin-1@example.test', 'Twin Person · twin-2@example.test'])
    said().answer = (persons) => persons.map((person) => ({ person, status: 'current', jobs: [{ job: 'Cashier' }] }))
    expect(await labels()).toEqual(['Twin Person · twin-1@example.test · Cashier', 'Twin Person · twin-2@example.test · Cashier'])
    said().delay = 600
    expect(await labels()).toEqual(['Twin Person · twin-1@example.test', 'Twin Person · twin-2@example.test'])
    await new Promise((done) => setTimeout(done, 700)) // the late answer ends inside this test's own transaction
  })

  // The case found on 23-Dec-2026: the share was refused with "Unknown filter field", because whether the colleague
  // still signs in was asked as the sharer's own filter.
  for (const reads of ["only people's full names", 'nothing of Person'] as const)
    test(`whom the picker offers can be shared with, assigned, mentioned, asked and named by an app, by someone who may read ${reads}`, async ({ admin, createUser }) => {
      await makeTable(admin, { name: 'Pd Note', title_column: 'title', columns: ['title'] })
      await grantRole(admin, { role: 'Pd Writer', table: ['Pd Note', 'Comment', 'ToDo'], can_read: true, can_create: true, can_write: true })
      await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Pd Names' } })
      const person = await admin.get<{ columns: { row_id: string; column_name: string }[] }>('/api/table/Table/Person')
      await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'Pd Names', operation: 'read', column_rule: 'listed',
        columns: [{ target_column: person.columns.find((c) => c.column_name === 'full_name')!.row_id }] } })
      const giver = await createUser({ roles: ['Pd Writer', ...(reads === 'nothing of Person' ? [] : ['Pd Names'])] })
      const colleague = await createUser({ email: 'pd-ravi@example.test', fullName: 'Ravi Nair', roles: ['Pd Writer'] })
      const outsider = await createUser({ email: 'pd-ravina@example.test', fullName: 'Ravina Outside', roles: [] })
      const { row_id } = await giver.post<{ row_id: string }>('/api/save_row', { table: 'Pd Note', row: { title: 'Count shelf 4' } })
      const { people } = await giver.get<{ people: { row_id: string }[] }>('/api/people/pick?q=ravi')
      expect(people.map((p) => p.row_id)).toEqual([colleague.user, outsider.user])
      expect(await enabledPeople(people.map((p) => p.row_id), giver.user!)).toHaveLength(2)

      await expectStatus(await giver.fetch('/api/shares', { method: 'POST', body: JSON.stringify({ table: 'Pd Note', row_id, person: outsider.user, may: 'view' }) }), 201)
      for (const { row_id: to } of people) await giver.post('/api/assign', { table: 'Pd Note', row_id, assign_to: to })
      await giver.post('/api/save_row', { table: 'Comment', row: { ref_table: 'Pd Note', ref_name: row_id, content: 'For @[Ravi Nair] and @[Ravina Outside]' } })
      await giver.post('/api/save_row', { table: 'Comment', row: { ref_table: 'Pd Note', ref_name: row_id, content: 'Done?', kind: 'Question', asked_of: colleague.user } })
      const told = async (who: string) => (await sql`select subject from notification_log where for_user = ${who}`).map((n) => String(n.subject)).join()
      for (const { row_id: to } of people) expect(await told(to)).toMatch(/mentioned you/)
    })

  test('an app writes a person into a row for someone who may not read people; a record they may not read stays refused', async ({ admin, createUser }) => {
    await makeTable(admin, { name: 'Pd Closed', columns: ['title'] })
    await makeTable(admin, { name: 'Pd Visit', columns: [{ column_name: 'lead', column_type: 'Reference', reference_table: 'Person' },
      { column_name: 'about', column_type: 'Reference', reference_table: 'Pd Closed' }] })
    await grantRole(admin, { role: 'Pd Planner', table: 'Pd Visit', can_read: true, can_create: true })
    const closed = (await admin.post<{ row_id: string }>('/api/save_row', { table: 'Pd Closed', row: { title: 'Not theirs' } })).row_id
    const planner = (await createUser({ roles: ['Pd Planner'] })).user!
    const lead = await makePerson({ full_name: 'Lead Person' })
    const create = (values: Record<string, string>) => {
      const access = callerDocuments('visits', ['Pd Visit'], planner)
      return access.documents.create('Pd Visit', values).finally(() => access.close().catch(() => {}))
    }
    expect(await create({ lead })).toMatchObject({ lead })
    await expect(create({ lead, about: closed })).rejects.toMatchObject({ type: 'PermissionError' })
    await expect(create({ lead: 'psn_nobodyaaaaaaaaaaaaa' })).rejects.toMatchObject({ type: 'ValidationError' })
  })

  test('the person picker names someone with neither a name nor an address as (no name)', async () => {
    const nobody = await makePerson({})
    expect((await pickPeople('', 'Administrator', 50)).find((p) => p.row_id === nobody)).toEqual({ row_id: nobody, label: '(no name)' })
  })

  test('two members with the same name are listed in a steady order, by their ids', async ({ admin, createUser }) => {
    const table = await makeTable(admin, { name: 'Twin Notes', access_policy: { version: 1, roles: ['Twin Member'] }, columns: ['title'] })
    await grantRole(admin, { table: table.name, role: 'Twin Member', can_read: true })
    const one = await createUser({ roles: ['Twin Member'], fullName: 'Asha Patel' })
    const two = await createUser({ roles: ['Twin Member'], fullName: 'Asha Patel' })
    const { data } = await one.get<{ data: { row_id: string }[] }>(`/api/table_members/${encodeURIComponent(table.name)}`)
    expect(data.map((m) => m.row_id)).toEqual([one.user!, two.user!].sort())
  })

  test('a Table with no mandatory access has no member directory', async ({ admin }) => {
    await expectRefused(admin.get('/api/table_members/ToDo'), 403, 'This Table has no member directory')
  })
})
