// merging-people (#1952): one person's record folded into another, through the row actions the Admin and an assistant
// both use. Made-up people throughout.
import { randomBytes } from 'node:crypto'
import { afterEach, expect, vi } from 'vitest'
import type { MergeInto, MergeState, MergeUndone } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { createUserWithRole, expectRefused, expectStatus, grantRole, makePerson, makeTable } from '../fixtures'
import { connectAgent, issueToken } from '../agent-driver'
import { configureDelegated, configureGoogle, linkDelegated } from '../identity-fixtures'
import { googleSignIn, redeemSession } from '../google-mock'
import { TENANT, configureMicrosoft, microsoftSignIn } from '../microsoft-mock'
import { sql } from '../../src/db'
import { saveDoc } from '../../src/document'
import { _setDelegatedFetch } from '../../src/delegated-login'
import { linkIdentity } from '../../src/identities'
import { tableRelation } from '../../src/table-engine'

const scenario = scenarioFor(test, 'merging-people')
afterEach(() => { _setDelegatedFetch(null); vi.unstubAllEnvs() })

const OID = '5f1e2d3c-4b5a-4968-8776-655443322110'
const action = (person: string, name: string) => `/api/table/Person/${person}:${name}`
const merge = (who: TestClient, closed: string, kept: string) => who.post<MergeInto>(action(closed, 'merge_into'), { into: kept })
const undo = (who: TestClient, closed: string) => who.post<MergeUndone>(action(closed, 'undo_merge'), {})
const stateOf = (who: TestClient, person: string) => who.get<MergeState>(action(person, 'merges'))
const person = async (id: string) => (await sql`select enabled, replaced_by, email, username from person where row_id = ${id}`)[0]!
const rolesOf = async (id: string) => (await sql`select role from has_role where parent = ${id} and parenttype = 'Person' order by role`).map((r) => String(r.role))
const peopleCount = async () => Number((await sql`select count(*)::int as n from person`)[0]!.n)
const withRoles = (...roles: string[]) => ({ roles: roles.map((role) => ({ role })) })
const roles = async (admin: TestClient, ...names: string[]) => { for (const role of names) await grantRole(admin, { role, table: [] }) }

// The ways in, and who each one opens.
const PASSWORD = 'Lakeside-Store-Pw-1'
const setPassword = (admin: TestClient, id: string, password = PASSWORD) => admin.post('/api/set_password', { user: id, password })
const byPassword = async (api: TestClient, usr: string, pwd = PASSWORD) => {
  const res = await api.fetch('/api/login', { method: 'POST', body: JSON.stringify({ usr, pwd }) })
  return res.ok ? ((await res.json()) as { token: string; user: { row_id: string } }) : null
}
const byHrLogin = async (api: TestClient, usr: string) => {
  _setDelegatedFetch((async () => Response.json({ token: 'opaque' })) as unknown as typeof fetch)
  const res = await api.fetch('/api/login/delegated', { method: 'POST', body: JSON.stringify({ usr, pwd: 'their-hr-password', method: 'stylehr' }) })
  return res.ok ? ((await res.json()) as { user: { row_id: string } }).user.row_id : null
}
const byGoogle = async (api: TestClient, subject: string) => (await redeemSession(api, await googleSignIn(api, 'ravi@gmail.com', { subject }))).user.row_id
const byMicrosoft = async (api: TestClient) => (await redeemSession(api, await microsoftSignIn(api, 'ravi@lakeside.example', { oid: OID }))).user.row_id
const googleLink = (id: string, subject: string) =>
  sql`insert into sign_in_identity ${sql({ id: 'uid_' + randomBytes(6).toString('hex'), person_id: id, method: 'google', subject, linked_by: 'test' })}`

/** Ravi Kumar R (kept) and Ravi Kumar (closed), and a Delivery Table whose driver is a person. */
async function twoRavis(admin: TestClient, keptValues: object = {}, closedValues: object = {}) {
  const kept = await makePerson({ full_name: 'Ravi Kumar R', ...keptValues })
  const closed = await makePerson({ full_name: 'Ravi Kumar', ...closedValues })
  await makeTable(admin, { name: 'Delivery', columns: ['title', { column_name: 'driver', column_type: 'Reference', reference_table: 'Person' }] })
  return { kept, closed }
}
const stored = tableRelation
const deliver = async (title: string, driver: string) => String((await saveDoc('Delivery', { title, driver }, 'Administrator', 'insert')).row_id)
const driverOf = async (id: string) => String((await sql`select driver from ${sql(await stored('Delivery'))} where row_id = ${id}`)[0]!.driver)

scenario('Each way of signing in opens the kept record', async ({ api, admin }, step) => {
  let kept!: string, closed!: string, before!: number
  await step('Ravi Kumar R, who signs in with Google', async () => {
    await configureGoogle({ allowed_email_domains: '' })
    kept = await makePerson({ full_name: 'Ravi Kumar R' })
    await googleLink(kept, 'g-ravi')
  })
  await step('Ravi Kumar, who signs in with the HR login, with Microsoft and with a password', async () => {
    await configureDelegated()
    await configureMicrosoft({ allowed_email_domains: 'lakeside.example' })
    closed = await makePerson({ full_name: 'Ravi Kumar', username: 'ravi.k' })
    await linkDelegated(closed, 'ravi_k', { subject: 'TN-1001' })
    await linkIdentity(closed, { method: 'microsoft', subject: `${TENANT}/${OID}` }, 'Administrator')
    await setPassword(admin, closed)
    expect(await byHrLogin(api, 'ravi_k')).toBe(closed)
    expect(await byMicrosoft(api)).toBe(closed)
    expect((await byPassword(api, 'ravi.k'))?.user.row_id).toBe(closed)
    before = await peopleCount()
  })
  await step('a System Manager merges Ravi Kumar into Ravi Kumar R', () => merge(admin, closed, kept))
  await step('signing in with Google, with the HR login, with Microsoft and with that password each opens Ravi Kumar R', async () => {
    expect(await byGoogle(api, 'g-ravi')).toBe(kept)
    expect(await byHrLogin(api, 'ravi_k')).toBe(kept)
    expect(await byMicrosoft(api)).toBe(kept)
    expect((await byPassword(api, 'ravi.k'))?.user.row_id).toBe(kept)
    expect(await sql`select count(*)::int as n from sign_in_identity where person_id = ${closed}`).toEqual([{ n: 0 }])
  })
  await step('there are no more people than before', async () => expect(await peopleCount()).toBe(before))
})

scenario('Both had a password', async ({ api, admin }, step) => {
  let kept!: string, closed!: string
  await step('Ravi Kumar R and Ravi Kumar each have a password of their own', async () => {
    kept = await makePerson({ full_name: 'Ravi Kumar R', username: 'ravi.r' })
    closed = await makePerson({ full_name: 'Ravi Kumar', username: 'ravi.k' })
    await setPassword(admin, kept, 'Kept-Own-Password-1')
    await setPassword(admin, closed, 'Closed-Own-Password-1')
  })
  await step('a System Manager merges Ravi Kumar into Ravi Kumar R', () => merge(admin, closed, kept))
  await step("Ravi Kumar R's password still opens Ravi Kumar R", async () =>
    expect((await byPassword(api, 'ravi.r', 'Kept-Own-Password-1'))?.user.row_id).toBe(kept))
  await step("Ravi Kumar's password opens nothing", async () => {
    expect(await byPassword(api, 'ravi.k', 'Closed-Own-Password-1')).toBeNull()
    expect(await byPassword(api, 'ravi.r', 'Closed-Own-Password-1')).toBeNull()
    // The kept record has a username of its own, so it does not take the other's.
    expect((await person(kept)).username).toBe('ravi.r')
  })
})

scenario('Roles and records arrive once each', async ({ admin }, step) => {
  let kept!: string, closed!: string, delivery!: string, assignment!: string
  await step('Ravi Kumar R holds the role Store Keeper, and Ravi Kumar holds Store Keeper and Auditor', async () => {
    await roles(admin, 'Store Keeper', 'Auditor')
    ;({ kept, closed } = await twoRavis(admin, withRoles('Store Keeper'), withRoles('Store Keeper', 'Auditor')))
  })
  await step('a delivery whose driver is Ravi Kumar, and a record shared with each of them', async () => {
    delivery = await deliver('Rice to Lakeside', closed)
    for (const [who, id] of [[kept, 'shr-kept'], [closed, 'shr-closed']] as const)
      await sql`insert into share ${sql({ row_id: id, share_table: 'Delivery', share_name: delivery, read: true, write: false, person: who })}`
  })
  await step('a business role held by Ravi Kumar, named by his id in plain text', async () => {
    await makeTable(admin, { name: 'Role Assignment', columns: ['business_role', 'holder'] })
    assignment = String((await saveDoc('Role Assignment', { business_role: 'Owner Director', holder: closed }, 'Administrator', 'insert')).row_id)
  })
  await step('a System Manager merges Ravi Kumar into Ravi Kumar R', async () => {
    const done = await merge(admin, closed, kept)
    // The role and the share the kept record already had are the two left where they were.
    expect(done).toMatchObject({ kept, closed, left: 2 })
  })
  await step('Ravi Kumar R holds Store Keeper once and Auditor', async () => expect(await rolesOf(kept)).toEqual(['Auditor', 'Store Keeper']))
  await step("the delivery's driver is Ravi Kumar R, and the record is shared with Ravi Kumar R once", async () => {
    expect(await driverOf(delivery)).toBe(kept)
    expect(await sql`select row_id from share where share_name = ${delivery} and person = ${kept}`).toEqual([{ row_id: 'shr-kept' }])
  })
  await step('the business role is held by Ravi Kumar R', async () =>
    expect(await sql`select holder from ${sql(await stored('Role Assignment'))} where row_id = ${assignment}`).toEqual([{ holder: kept }]))
})

scenario('The closed record is off and names the kept one', async ({ api, admin }, step) => {
  let kept!: string, closed!: string, delivery!: string, token!: string
  const whoami = () => api.fetch('/api/whoami', { headers: { authorization: `Bearer ${token}` } })
  await step('Ravi Kumar is signed in, and has created a delivery', async () => {
    ;({ kept, closed } = await twoRavis(admin, {}, { username: 'ravi.k' }))
    await setPassword(admin, closed)
    token = (await byPassword(api, 'ravi.k'))!.token
    await expectStatus(await whoami(), 200)
    delivery = await deliver('Rice to Lakeside', kept)
    await sql`update ${sql(await stored('Delivery'))} set created_by = ${closed} where row_id = ${delivery}`
  })
  await step('a System Manager merges Ravi Kumar into Ravi Kumar R', () => merge(admin, closed, kept))
  await step("Ravi Kumar's record is switched off, names Ravi Kumar R as the record it was merged into, and can no longer be changed", async () => {
    expect(await person(closed)).toMatchObject({ enabled: false, replaced_by: kept })
    expect(await stateOf(admin, closed)).toMatchObject({ may_merge: false, merged_into: { id: kept, name: 'Ravi Kumar R' }, merge: { by: { id: 'Administrator' }, may_undo: true } })
    const [{ updated_at }] = await sql`select updated_at from person where row_id = ${closed}`
    await expectRefused(admin.post('/api/save_row', { table: 'Person', row: { row_id: closed, updated_at, full_name: 'Ravi K' } }), 409)
  })
  await step("Ravi Kumar's open session has ended", async () => { await expectStatus(await whoami(), 401) })
  await step('the delivery still says Ravi Kumar created it', async () =>
    expect(await sql`select created_by from ${sql(await stored('Delivery'))} where row_id = ${delivery}`).toEqual([{ created_by: closed }]))
  await step("both records' Activity say who merged them", async () => {
    type Told = { versions: { created_by: string; data: { merge?: { action: string; other: string } } }[]; people: Record<string, { name?: string }> }
    const told = async (id: string) => {
      const activity = await admin.get<Told>(`/api/activity/Person/${id}`)
      return activity.versions.flatMap((v) => (v.data.merge ? [[v.created_by, v.data.merge.action, activity.people[v.data.merge.other]?.name]] : []))
    }
    expect(await told(closed)).toEqual([['Administrator', 'merged_into', 'Ravi Kumar R']])
    expect(await told(kept)).toEqual([['Administrator', 'took_in', 'Ravi Kumar']])
  })
})

scenario('Merges that are refused', async ({ admin, createUser }, step) => {
  let closed!: string, kept!: string, off!: string, merged!: string
  await step('Ravi Kumar R and Ravi Kumar, a record that is switched off, and a record that was merged away', async () => {
    kept = await makePerson({ full_name: 'Ravi Kumar R' })
    closed = await makePerson({ full_name: 'Ravi Kumar' })
    off = await makePerson({ full_name: 'Devi Off', enabled: false })
    merged = await makePerson({ full_name: 'Gone Ganesh' })
    await merge(admin, merged, kept)
  })
  await step('a System Manager tries to merge Ravi Kumar into itself, into the built-in Administrator, into the record that is switched off, and into the record that was merged away')
  await step('each is refused, saying why', async () => {
    await expectRefused(merge(admin, closed, closed), 417, 'cannot be merged into itself')
    await expectRefused(merge(admin, closed, 'Administrator'), 417, 'built-in account')
    await expectRefused(merge(admin, closed, off), 417, 'Devi Off is switched off')
    await expectRefused(merge(admin, closed, merged), 417, 'Gone Ganesh was itself merged into another record')
    await expectRefused(merge(admin, closed, ''), 417, 'Pick the person')
    await expectRefused(merge(admin, closed, 'psn_nobodyatallnobodyatal'), 417, 'Pick the person')
    await expectRefused(merge(admin, 'psn_nobodyatallnobodyatal', kept), 404)
    await expectRefused(merge(admin, 'Guest', kept), 417, 'built-in account')
    expect(await person(closed)).toMatchObject({ enabled: true, replaced_by: null })
  })
  await step('the record that was merged away cannot be merged again', () =>
    expectRefused(merge(admin, merged, closed), 417, 'Gone Ganesh has already been merged'))
  await step('a System Manager cannot merge Ravi Kumar into their own record', async () => {
    const manager = await createUser({ roles: ['System Manager'], fullName: 'Meena Das' })
    await expectRefused(merge(manager, closed, manager.user!), 417, 'your own record')
    await expectRefused(merge(manager, manager.user!, closed), 417, 'your own record')
  })
})

scenario('Only someone given the right may merge', async ({ admin, createUser }, step) => {
  let meena!: TestClient, bala!: TestClient, kept!: string, closed!: string
  await step('Meena Das holds a role that may merge people, and Bala Nair may change people but not merge them', async () => {
    meena = await createUserWithRole(admin, createUser, { role: 'People Merger', table: 'Person', can_read: true }, { fullName: 'Meena Das' })
    await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'People Merger', operation: 'merge', scope_mode: 'all', column_rule: 'basic' } })
    bala = await createUserWithRole(admin, createUser, { role: 'People Clerk', table: 'Person', can_read: true, can_write: true, can_create: true }, { fullName: 'Bala Nair' })
    kept = await makePerson({ full_name: 'Ravi Kumar R' })
    closed = await makePerson({ full_name: 'Ravi Kumar' })
    // The right is Person's alone.
    await expectRefused(admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Role', role: 'People Merger', operation: 'merge', scope_mode: 'all', column_rule: 'basic' } }), 417, 'only to Person')
  })
  await step('Bala Nair tries to merge Ravi Kumar into Ravi Kumar R', async () => {
    expect(await stateOf(bala, closed)).toMatchObject({ may_merge: false })
  })
  await step('it is refused', async () => {
    await expectRefused(merge(bala, closed, kept), 403, 'right to merge people')
    await expectRefused(bala.get(action(closed, 'merge_preview') + `?into=${kept}`), 403)
    expect(await person(closed)).toMatchObject({ enabled: true, replaced_by: null })
  })
  await step('Meena Das merges Ravi Kumar into Ravi Kumar R', async () => {
    expect(await stateOf(meena, closed)).toMatchObject({ may_merge: true })
    await merge(meena, closed, kept)
  })
  await step('it is done', async () => {
    expect(await person(closed)).toMatchObject({ enabled: false, replaced_by: kept })
    // Undoing needs the same right.
    await expectRefused(undo(bala, closed), 403, 'right to merge people')
  })
  await step("Meena Das can merge neither a System Manager's record into another, nor another record into a System Manager's", async () => {
    const manager = await makePerson({ full_name: 'Asha Manager', ...withRoles('System Manager') })
    const other = await makePerson({ full_name: 'Ravi Other' })
    await expectRefused(merge(meena, manager, other), 403, 'Only a System Manager')
    await expectRefused(merge(meena, other, manager), 403, 'Only a System Manager')
    // Nor undo one a System Manager made.
    await merge(admin, other, manager)
    await expectRefused(undo(meena, other), 403, 'Only a System Manager')
    expect(await rolesOf(other)).toEqual([])
  })
})

scenario('A merge undone', async ({ api, admin }, step) => {
  let kept!: string, closed!: string, delivery!: string
  await step('Ravi Kumar was merged into Ravi Kumar R, which moved a role, the HR login, a password and a delivery', async () => {
    await roles(admin, 'Auditor')
    await configureDelegated()
    ;({ kept, closed } = await twoRavis(admin, {}, { username: 'ravi.k', email: 'ravi@lakeside.example', ...withRoles('Auditor') }))
    await linkDelegated(closed, 'ravi_k', { subject: 'TN-1001' })
    await setPassword(admin, closed)
    delivery = await deliver('Rice to Lakeside', closed)
    await merge(admin, closed, kept)
    expect(await person(kept)).toMatchObject({ username: 'ravi.k', email: 'ravi@lakeside.example' })
    expect(await rolesOf(kept)).toEqual(['Auditor'])
  })
  let undone!: MergeUndone
  await step('the System Manager undoes the merge', async () => { undone = await undo(admin, closed) })
  await step('Ravi Kumar\'s record is on again with its role, its HR login, its password, its username and its delivery', async () => {
    expect(undone).toMatchObject({ kept, closed, not_restored: [] })
    expect(await person(closed)).toEqual({ enabled: true, replaced_by: null, email: 'ravi@lakeside.example', username: 'ravi.k' })
    expect(await rolesOf(closed)).toEqual(['Auditor'])
    expect(await byHrLogin(api, 'ravi_k')).toBe(closed)
    expect((await byPassword(api, 'ravi.k'))?.user.row_id).toBe(closed)
    expect(await driverOf(delivery)).toBe(closed)
  })
  await step('Ravi Kumar R has only what it had before', async () => {
    expect(await person(kept)).toEqual({ enabled: true, replaced_by: null, email: null, username: null })
    expect(await rolesOf(kept)).toEqual([])
    expect(await sql`select 1 from sign_in_identity where person_id = ${kept}`).toEqual([])
    expect(await sql`select 1 from person_credential where person_id = ${kept}`).toEqual([])
  })
  await step("both records' Activity say the merge was undone", async () => {
    for (const id of [kept, closed])
      expect((await sql`select data->'merge'->>'action' as action from version where ref_table = 'Person' and ref_name = ${id} and data ? 'merge' order by created_at`).map((v) => v.action))
        .toEqual([id === kept ? 'took_in' : 'merged_into', 'undone'])
    // Once undone, there is nothing left to undo, and the two can be merged again.
    await expectRefused(undo(admin, closed), 417, 'no merge of this record to undo')
    expect(await stateOf(admin, closed)).toMatchObject({ may_merge: true, merged_into: null, merge: null })
    await merge(admin, closed, kept)
  })
})

scenario('What changed since is left and counted', async ({ admin }, step) => {
  let kept!: string, closed!: string, delivery!: string, other!: string
  await step('Ravi Kumar was merged into Ravi Kumar R, and the delivery that moved was then given to another driver', async () => {
    ;({ kept, closed } = await twoRavis(admin))
    delivery = await deliver('Rice to Lakeside', closed)
    await merge(admin, closed, kept)
    other = await makePerson({ full_name: 'Kavya Menon' })
    await sql`update ${sql(await stored('Delivery'))} set driver = ${other} where row_id = ${delivery}`
  })
  let undone!: MergeUndone
  await step('the System Manager undoes the merge', async () => { undone = await undo(admin, closed) })
  await step('the delivery stays with that driver', async () => expect(await driverOf(delivery)).toBe(other))
  await step('the answer says one record was not put back', () => expect(undone.not_restored).toEqual([{ what: 'Delivery', rows: 1 }]))
})

scenario('Undo waits for a later merge', async ({ admin }, step) => {
  let first!: string, second!: string, third!: string
  await step('Ravi Kumar was merged into Ravi Kumar R, and Ravi Kumar R was then merged into Ravi K', async () => {
    first = await makePerson({ full_name: 'Ravi Kumar' })
    second = await makePerson({ full_name: 'Ravi Kumar R' })
    third = await makePerson({ full_name: 'Ravi K' })
    await merge(admin, first, second)
    await merge(admin, second, third)
  })
  await step("Ravi Kumar's record leads straight to Ravi K", async () => expect((await person(first)).replaced_by).toBe(third))
  await step('the System Manager tries to undo the first merge')
  await step('it is refused, naming the later merge', async () => {
    const later = String((await sql`select id from person_merge where loser_id = ${second}`)[0]!.id)
    await expectRefused(undo(admin, first), 409, `merge ${later}`)
    // Undone in order, newest first, both come back.
    await undo(admin, second)
    expect((await person(first)).replaced_by).toBe(second)
    await undo(admin, first)
    expect(await person(first)).toMatchObject({ enabled: true, replaced_by: null })
  })
})

scenario('An assistant merges two records', async ({ admin }, step) => {
  let agent!: Awaited<ReturnType<typeof connectAgent>>, kept!: string, closed!: string
  await step('an assistant connected for a System Manager', async () => {
    agent = await connectAgent(await issueToken(admin))
    kept = await makePerson({ full_name: 'Ravi Kumar R' })
    closed = await makePerson({ full_name: 'Ravi Kumar' })
  })
  let actions!: { row_actions: { action: string; effect: string }[] }
  await step("it asks what can be done with a person's record", async () => { actions = await agent.ok('list_table_actions', { table: 'Person' }) })
  await step('previewing a merge, merging and undoing a merge are among the answers', async () => {
    const effect = (name: string) => actions.row_actions.find((a) => a.action === name)?.effect
    expect([effect('merge_preview'), effect('merge_into'), effect('undo_merge')]).toEqual(['read', 'write', 'write'])
    const preview = await agent.ok<{ refused: string | null; close: { name: string }; keep: { name: string } }>('run_table_action', { table: 'Person', id: closed, action: 'merge_preview', args: { into: kept } })
    expect(preview).toMatchObject({ refused: null, close: { name: 'Ravi Kumar' }, keep: { name: 'Ravi Kumar R' } })
  })
  await step('it merges Ravi Kumar into Ravi Kumar R', () => agent.ok('run_table_action', { table: 'Person', id: closed, action: 'merge_into', args: { into: kept } }))
  await step("Ravi Kumar's record leads to Ravi Kumar R", async () => {
    expect(await person(closed)).toMatchObject({ enabled: false, replaced_by: kept })
    // It says an assistant did it, as an assistant's other changes do.
    expect(await sql`select data->'agent' is not null as agent from version where ref_table = 'Person' and ref_name = ${closed} and data ? 'merge'`).toEqual([{ agent: true }])
  })
})
