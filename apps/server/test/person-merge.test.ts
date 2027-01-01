// #1952: the corners of a merge the scenarios (test/scenarios/merging-people.test.ts) do not walk: what the preview
// says, rows the kept record already has, keys of several columns, and what an Undo cannot put back. Made-up people.
import { afterEach, describe, expect, vi } from 'vitest'
import type { MergeInto, MergePreview, MergeState, MergeUndone } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { createUserWithRole, expectRefused, expectStatus, grantRole, makePerson, makeTable } from './fixtures'
import { configureDelegated, giveEmployeeCode, inviteGoogleRaw, linkDelegated } from './identity-fixtures'
import { sql } from '../src/db'
import { saveDoc } from '../src/document'
import { MERGE_FATE } from '../src/person-merge'
import { classifyColumns } from '../src/person-registry'
import { PLATFORM_SCHEMA } from '../src/platform-schema'
import { tableRelation } from '../src/table-engine'

afterEach(() => vi.unstubAllEnvs())

const action = (person: string, name: string) => `/api/table/Person/${person}:${name}`
const merge = (who: TestClient, closed: string, kept: string) => who.post<MergeInto>(action(closed, 'merge_into'), { into: kept })
const undo = (who: TestClient, closed: string) => who.post<MergeUndone>(action(closed, 'undo_merge'), {})
const preview = (who: TestClient, closed: string, kept: string) => who.get<MergePreview>(`${action(closed, 'merge_preview')}?into=${kept}`)
const person = async (id: string) => (await sql`select enabled, replaced_by, email, username from person where row_id = ${id}`)[0]!
const pair = async (kept: object = {}, closed: object = {}) =>
  ({ kept: await makePerson({ full_name: 'Ravi Kumar R', ...kept }), closed: await makePerson({ full_name: 'Ravi Kumar', ...closed }) })
const delivery = async (admin: TestClient) => {
  await makeTable(admin, { name: 'Delivery', columns: ['title', { column_name: 'driver', column_type: 'Reference', reference_table: 'Person' }] })
  return (title: string, driver: string) => saveDoc('Delivery', { title, driver }, 'Administrator', 'insert').then((row) => String(row.row_id))
}

describe('what the merge does with each person id', () => {
  test('every person id a platform relation declares has a fate, and every fate names one', async () => {
    const { classified } = await classifyColumns()
    const declared = classified.filter((c) => c.schema === PLATFORM_SCHEMA && c.rule === 'declared' && c.class === 'id')
    expect(declared.filter((c) => !MERGE_FATE[c.relation]?.[c.column]).map((c) => `${c.relation}.${c.column}`)).toEqual([])
    const known = new Set(declared.map((c) => `${c.relation}.${c.column}`))
    expect(Object.entries(MERGE_FATE).flatMap(([relation, columns]) => Object.keys(columns).map((column) => `${relation}.${column}`)).filter((at) => !known.has(at))).toEqual([])
  })
})

describe('the comparison before a merge', () => {
  test('the record with the employee record is the one suggested, whichever way round they were picked', async ({ admin }) => {
    await configureDelegated()
    const { kept, closed } = await pair({ email: 'ravi@lakeside.example' })
    const third = await makePerson({ full_name: 'Ravi K' })
    await linkDelegated(closed, 'ravi_k', { subject: 'TN-1001' })
    expect(await preview(admin, closed, kept)).toMatchObject({
      suggestion: 'swap', refused: null,
      close: { name: 'Ravi Kumar', employee_codes: ['TN-1001'], employee_record: true, sign_ins: [{ method: 'StyleHR', name: 'ravi_k', waiting: false }] },
      keep: { name: 'Ravi Kumar R', email: 'ravi@lakeside.example', employee_record: false, sign_ins: [] },
    })
    expect((await preview(admin, kept, closed)).suggestion).toBe('keep')
    expect((await preview(admin, kept, third)).suggestion).toBeNull()
    await giveEmployeeCode(kept, 'KL-2002')
    expect((await preview(admin, closed, kept)).suggestion).toBeNull()
  })

  test('it says what would move, and what the manager should know first', async ({ admin }) => {
    await configureDelegated()
    await grantRole(admin, { role: 'Auditor', table: [] })
    const deliver = await delivery(admin)
    const { kept, closed } = await pair({ username: 'ravi.r', roles: [{ role: 'System Manager' }, { role: 'Auditor' }] }, { username: 'ravi.k', enabled: false, roles: [{ role: 'Auditor' }] })
    await linkDelegated(closed, 'ravi_k', { subject: 'TN-1001' })
    for (const id of [kept, closed]) await admin.post('/api/set_password', { user: id, password: 'Lakeside-Store-Pw-1' })
    const one = await deliver('Rice to Lakeside', closed)
    await sql`insert into data_scope ${sql({ row_id: 'scope-ravi', allow_table: 'Delivery', for_value: one, person: closed })}`
    await sql`insert into access_token ${sql({ id: 'tok-ravi', label: 'my agent', token_hash: 'made-up-hash', person: closed })}`
    const said = await preview(admin, closed, kept)
    expect(said.refused).toBeNull()
    expect(said.moves).toEqual(expect.arrayContaining([
      { what: 'Delivery', rows: 1, already_there: 0 },
      { what: 'Has Role', rows: 0, already_there: 1 },
      { what: 'Data Scope', rows: 1, already_there: 0 },
    ]))
    expect(said.close.sign_ins).toEqual([{ method: 'StyleHR', name: 'ravi_k', waiting: false }, { method: 'Password', name: 'ravi.k', waiting: false }])
    expect(said.notes).toEqual([
      "Both have a password. Ravi Kumar R's stays; the other one stops working.",
      "Ravi Kumar R will hold System Manager. An outside login does not open a System Manager's account, so that way of signing in will stop working.",
      'Ravi Kumar sees only some rows of Delivery. After the merge Ravi Kumar R will be limited to those rows too.',
      'Ravi Kumar has 1 access token. They are not moved and stop working.',
      'Ravi Kumar is already switched off.',
      "Ravi Kumar's username ravi.k is not carried over, because Ravi Kumar R has one. A password, or a first Google or Microsoft sign-in, under it will not find Ravi Kumar R.",
    ])
    // Nothing has changed.
    expect(await person(closed)).toMatchObject({ replaced_by: null, username: 'ravi.k' })
    // Merged, the record that was off stays off when the merge is undone.
    await merge(admin, closed, kept)
    await undo(admin, closed)
    expect(await person(closed)).toMatchObject({ enabled: false, replaced_by: null })
  })

  test('a merge that would be refused says why beside the two records; one of nobody is refused outright', async ({ admin }) => {
    const { kept, closed } = await pair()
    expect(await preview(admin, closed, closed)).toMatchObject({ refused: 'A record cannot be merged into itself.', moves: [], notes: [] })
    await expectRefused(preview(admin, closed, 'psn_nobodyatallnobodyatal'), 417, 'Pick the person')
    await expectRefused(preview(admin, 'psn_nobodyatallnobodyatal', kept), 404)
    await expectRefused(admin.get<MergeState>(action('psn_nobodyatallnobodyatal', 'merges')), 404)
  })

  test('the actions are Person\'s alone', async ({ admin }) => {
    const { kept, closed } = await pair()
    await expectRefused(admin.get(`/api/table/Role/${closed}:merges`), 404, 'No such action')
    await expectRefused(admin.get(`/api/table/Role/${closed}:merge_preview?into=${kept}`), 404, 'No such action')
    await expectRefused(admin.post(`/api/table/Role/${closed}:merge_into`, { into: kept }), 404, 'No such action')
    await expectRefused(admin.post(`/api/table/Role/${closed}:undo_merge`, {}), 404, 'No such action')
  })
})

describe('rows the kept record already has, or that cannot move', () => {
  test('they stay on the closed record and are counted; the rest move, and an Undo brings those back', async ({ admin }) => {
    const deliver = await delivery(admin)
    await makeTable(admin, { name: 'Handover', columns: ['title', { column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' }, { column_name: 'about', column_type: 'Reference', table_column: 'about_table' }] })
    const { kept, closed } = await pair()
    const [d1, d2] = [await deliver('Rice', kept), await deliver('Wheat', kept)]
    const star = (who: string, row: string) => sql`insert into starred_record ${sql({ person: who, ref_table: 'Delivery', ref_name: row, place: 0 })}`
    const follow = (who: string, mode: string) => sql`insert into conversation_follow ${sql({ person: who, ref_table: 'Delivery', ref_name: d1, mode })}`
    const introduce = (who: string, what: string) => sql`insert into introduction ${sql({ row_id: `intro-${what}`, person: who, they_are: 'Vendor', what_they_do: what, place: 'Kochi' })}`
    await star(kept, d1); await star(closed, d1); await star(closed, d2)
    await follow(kept, 'Following'); await follow(closed, 'Muted')
    await introduce(kept, 'rice'); await introduce(closed, 'wheat')
    const handover = String((await saveDoc('Handover', { title: 'Keys', about_table: 'Person', about: closed }, 'Administrator', 'insert')).row_id)
    const aboutOf = async () => (await sql`select about from ${sql(await tableRelation('Handover'))} where row_id = ${handover}`)[0]!.about
    await sql`insert into single_value ${sql({ table_name: 'System Settings', field: 'motherduck_reviewer', value: closed })}
      on conflict (table_name, field) do update set value = excluded.value`
    const reviewer = async () => (await sql`select value from single_value where table_name = 'System Settings' and field = 'motherduck_reviewer'`)[0]!.value
    // Kavya may see only Ravi Kumar's record, and has it shared with her: after the merge, the record in use.
    const kavya = await makePerson({ full_name: 'Kavya Menon' })
    await sql`insert into data_scope ${sql({ row_id: 'scope-kavya', allow_table: 'Person', for_value: closed, person: kavya })}`
    await sql`insert into share ${sql({ row_id: 'share-kavya', share_table: 'Person', share_name: closed, read: true, write: false, person: kavya })}`
    const seenByKavya = async () => [(await sql`select for_value from data_scope where row_id = 'scope-kavya'`)[0]!.for_value, (await sql`select share_name from share where row_id = 'share-kavya'`)[0]!.share_name]
    const stars = async (who: string) => (await sql`select ref_name from starred_record where person = ${who} order by ref_name`).map((r) => r.ref_name)

    // The star both had, the follow the kept record has its own of, and the second introduction stay.
    expect(await merge(admin, closed, kept)).toMatchObject({ left: 3 })
    expect(await stars(kept)).toEqual([d1, d2].sort())
    expect(await stars(closed)).toEqual([d1])
    expect(await sql`select person, mode from conversation_follow where ref_name = ${d1} order by mode`).toEqual([{ person: kept, mode: 'Following' }, { person: closed, mode: 'Muted' }])
    expect(await sql`select what_they_do from introduction where person = ${kept}`).toEqual([{ what_they_do: 'rice' }])
    expect(await aboutOf()).toBe(kept)
    expect(await reviewer()).toBe(kept)
    expect(await seenByKavya()).toEqual([kept, kept])

    expect(await undo(admin, closed)).toMatchObject({ not_restored: [] })
    expect(await stars(kept)).toEqual([d1])
    expect(await stars(closed)).toEqual([d1, d2].sort())
    expect(await aboutOf()).toBe(closed)
    expect(await reviewer()).toBe(closed)
    expect(await seenByKavya()).toEqual([closed, closed])
  })

  test('a merge that fails part-way moves nothing', async ({ admin }) => {
    const deliver = await delivery(admin)
    await grantRole(admin, { role: 'Auditor', table: [] })
    const { kept, closed } = await pair({}, { roles: [{ role: 'Auditor' }] })
    await deliver('Rice', closed)
    await sql.unsafe(`create function featherbase.refuse_every_change() returns trigger language plpgsql as $$ begin raise exception 'this table takes no changes'; end $$`)
    await sql.unsafe(`create trigger refuse_changes before update on ${await tableRelation('Delivery')} for each row execute function featherbase.refuse_every_change()`)
    await expectStatus(await admin.fetch(action(closed, 'merge_into'), { method: 'POST', body: JSON.stringify({ into: kept }) }), 500)
    expect(await person(closed)).toMatchObject({ enabled: true, replaced_by: null })
    expect(await sql`select parent from has_role where role = 'Auditor' and parenttype = 'Person'`).toEqual([{ parent: closed }])
    expect(await sql`select 1 from person_merge where loser_id = ${closed}`).toEqual([])
  })
})

describe('what an Undo cannot put back', () => {
  test('an address another record has taken since, and a password set since, are left and said', async ({ admin }) => {
    const { kept, closed } = await pair({}, { email: 'ravi@lakeside.example', username: 'ravi.k' })
    await admin.post('/api/set_password', { user: closed, password: 'Lakeside-Store-Pw-1' })
    await merge(admin, closed, kept)
    expect(await person(kept)).toMatchObject({ email: 'ravi@lakeside.example', username: 'ravi.k' })
    // Since the merge: the kept record's address was changed, someone else was given the old one, and the password was set again.
    await sql`update person set email = 'ravi.r@lakeside.example' where row_id = ${kept}`
    await makePerson({ full_name: 'Kavya Menon', email: 'ravi@lakeside.example' })
    await admin.post('/api/set_password', { user: kept, password: 'A-Newer-Password-2' })
    expect((await undo(admin, closed)).not_restored).toEqual([
      { what: 'the email address, which another record now has', rows: 1 },
      { what: 'the password, which has been changed since', rows: 1 },
    ])
    expect(await person(closed)).toEqual({ enabled: true, replaced_by: null, email: null, username: 'ravi.k' })
    expect(await person(kept)).toMatchObject({ email: 'ravi.r@lakeside.example', username: null })
    expect(await sql`select person_id from person_credential where person_id in (${kept}, ${closed})`).toEqual([{ person_id: kept }])
    expect(await sql`select leftovers, undone_by from person_merge where loser_id = ${closed}`).toMatchObject([{ undone_by: 'Administrator', leftovers: [{ rows: 1 }, { rows: 1 }] }])
  })

  test('a merge of one\'s own record, or one the closed record no longer follows, is not undone', async ({ admin, createUser }) => {
    const manager = await createUser({ roles: ['System Manager'], fullName: 'Meena Das' })
    const closed = await makePerson({ full_name: 'Meena D' })
    await merge(admin, closed, manager.user!)
    expect(await manager.get<MergeState>(action(closed, 'merges'))).toMatchObject({ merge: { may_undo: false } })
    await expectRefused(undo(manager, closed), 417, 'your own record')
    const elsewhere = await makePerson({ full_name: 'Meena Elsewhere' })
    await sql`update person set replaced_by = ${elsewhere} where row_id = ${closed}`
    expect(await admin.get<MergeState>(action(closed, 'merges'))).toMatchObject({ merged_into: { id: elsewhere }, merge: null })
    await expectRefused(undo(admin, closed), 409, 'no longer leads to')
  })
})

describe('who may not merge, whatever their roles', () => {
  test('a service account, a test-mode sign-in, and someone who cannot open both records', async ({ api, admin, createUser }) => {
    const { kept, closed } = await pair()
    const withToken = (token: string) => (path: string, body?: object) =>
      api.fetch(path, { method: body ? 'POST' : 'GET', ...(body ? { body: JSON.stringify(body) } : {}), headers: { authorization: `Bearer ${token}` } })
    // A machine, even one that holds System Manager.
    const account = await admin.post<{ row_id: string }>('/api/service_accounts', { label: 'svc-merger' })
    await admin.post(`/api/service_accounts/${account.row_id}/roles`, { roles: ['System Manager'] })
    const machine = withToken((await admin.post<{ token: string }>('/api/access_tokens', { label: 'loader', owner: account.row_id })).token)
    await expectRefused(machine(action(closed, 'merge_into'), { into: kept }), 403, 'right to merge people')
    expect(await (await machine(action(closed, 'merges'))).json()).toMatchObject({ may_merge: false })

    // Someone with the right, signed in through test mode: a merge adds ways in, and an Undo switches a record back on.
    const merger = await createUserWithRole(admin, createUser, { role: 'People Merger', table: 'Person', can_read: true }, { fullName: 'Meena Das' })
    await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'People Merger', operation: 'merge', scope_mode: 'all', column_rule: 'basic' } })
    vi.stubEnv('DELEGATED_LOGIN_TEST_MODE', 'trust-any-password')
    await configureDelegated()
    await linkDelegated(merger.user!, 'meena_d')
    const signedIn = await api.fetch('/api/login/delegated', { method: 'POST', body: JSON.stringify({ usr: merger.user!, pwd: '', method: 'stylehr' }) })
    const testMode = withToken(((await (await expectStatus(signedIn, 200)).json()) as { token: string }).token)
    await expectRefused(testMode(action(closed, 'merge_into'), { into: kept }), 403, 'Not allowed from this sign-in')
    const other = await pair()
    await merge(admin, other.closed, other.kept)
    await expectRefused(testMode(action(other.closed, 'undo_merge'), {}), 403, 'Not allowed from this sign-in')

    // Signed in normally, but limited to some people's records: the others are not there to merge, or to ask about.
    await admin.post('/api/save_row', { table: 'Data Scope', row: { person: merger.user, allow_table: 'Person', for_value: kept } })
    await expectRefused(merge(merger, closed, kept), 404)
    await expectRefused(merge(merger, kept, closed), 404, 'no such person to keep')
    // Nor are they shown: the comparison would say what is on a record that is not theirs to open.
    await expectRefused(preview(merger, kept, closed), 404, 'no such person to keep')
    await expectRefused(merger.get(action(closed, 'merges')), 403, 'not yours to open')
    await expectRefused(merger.get(action('psn_nobodyatallnobodyatal', 'merges')), 404)
    expect(await person(closed)).toMatchObject({ enabled: true, replaced_by: null })
  })
})

describe('an Undo long after', () => {
  test('a column that is no longer one the merge moves is counted, not written to', async ({ admin }) => {
    const deliver = await delivery(admin)
    const { kept, closed } = await pair()
    const one = await deliver('Rice', closed)
    await merge(admin, closed, kept)
    await sql`update person_merge set moved = (select jsonb_agg(m || '{"column": "no_such_column"}') from jsonb_array_elements(moved) m) where loser_id = ${closed}`
    expect(await undo(admin, closed)).toMatchObject({ restored: 0, not_restored: [{ what: 'Delivery', rows: 1 }] })
    expect(await sql`select driver from ${sql(await tableRelation('Delivery'))} where row_id = ${one}`).toEqual([{ driver: kept }])
    expect(await person(closed)).toMatchObject({ enabled: true, replaced_by: null })
  })

  test('a form of the kept record left open from before the merge cannot save over what came in', async ({ admin }) => {
    const { kept, closed } = await pair()
    const [{ updated_at }] = await sql`select updated_at from person where row_id = ${kept}`
    await merge(admin, closed, kept)
    await expectRefused(admin.post('/api/save_row', { table: 'Person', row: { row_id: kept, updated_at, roles: [] } }), 409)
  })
})

describe('the right to merge, held by someone who is not a System Manager', () => {
  test('it reaches only records that hold no role they lack, and is given for all people or not at all', async ({ admin, createUser }) => {
    const merger = await createUserWithRole(admin, createUser, { role: 'People Merger', table: 'Person', can_read: true }, { fullName: 'Meena Das' })
    const grant = (scope_mode: string) => admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'People Merger', operation: 'merge', scope_mode, column_rule: 'basic' } })
    await expectRefused(grant('creator'), 417, 'given for all people')
    await grant('all')
    await grantRole(admin, { role: 'Finance Head', table: [] })
    const finance = { roles: [{ role: 'Finance Head' }] }
    // Either way round: into the record with the role would hand her a way in to it; out of it would hand the role on.
    const { kept, closed } = await pair(finance)
    await expectRefused(merge(merger, closed, kept), 403, 'holds a role you do not hold')
    await expectRefused(merge(merger, kept, closed), 403, 'holds a role you do not hold')
    await expectRefused(preview(merger, closed, kept), 403, 'holds a role you do not hold')
    // Nor may she undo such a merge a System Manager made.
    await merge(admin, closed, kept)
    await expectRefused(undo(merger, closed), 403, 'holds a role you do not hold')
    expect(await person(closed)).toMatchObject({ enabled: false, replaced_by: kept })
    // Records that hold only roles she holds too are hers to merge.
    const peers = await pair({ roles: [{ role: 'People Merger' }] }, {})
    expect(await merge(merger, peers.closed, peers.kept)).toMatchObject({ kept: peers.kept })
  })
})

describe('invitations that are waiting', () => {
  test('they outlast the address moving to the kept record, and moving back', async ({ admin }) => {
    // The kept record has no address and takes the closed one's: the database drops a person's invitations when their address changes.
    const { kept, closed } = await pair({}, { email: 'ravi@lakeside.example' })
    const own = await inviteGoogleRaw(kept, 'ravi.r@lakeside.example')
    const theirs = await inviteGoogleRaw(closed, 'ravi@lakeside.example')
    const invitations = async () => Object.fromEntries((await sql`select id, person_id from sign_in_identity where id in (${own}, ${theirs})`).map((r) => [r.id, r.person_id]))
    await merge(admin, closed, kept)
    expect(await person(kept)).toMatchObject({ email: 'ravi@lakeside.example' })
    expect(await invitations()).toEqual({ [own]: kept, [theirs]: kept })
    expect(await undo(admin, closed)).toMatchObject({ not_restored: [] })
    expect(await person(closed)).toMatchObject({ email: 'ravi@lakeside.example', enabled: true })
    expect(await invitations()).toEqual({ [own]: kept, [theirs]: closed })
  })
})

describe('an Undo after the kept person has left', () => {
  test('is refused while their record is switched off, since it would switch the other one on', async ({ admin }) => {
    const { kept, closed } = await pair()
    await merge(admin, closed, kept)
    await sql`update person set enabled = false where row_id = ${kept}`
    await expectRefused(undo(admin, closed), 417, 'Ravi Kumar R is switched off. Switch it on first')
    expect(await person(closed)).toMatchObject({ enabled: false, replaced_by: kept })
  })
})
