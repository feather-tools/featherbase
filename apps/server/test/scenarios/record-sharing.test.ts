// record-sharing (#1661): one person gives one person one record. The scenario about an app's page and the Admin
// is in apps/web/test/scenarios/record-sharing.test.tsx.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import type { RecordShares } from 'shared'
import { sql } from '../../src/db'
import { deleteStored } from '../../src/storage'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { expectRefused, expectStatus, grantRole, makeTable, patchDoc, tableRef } from '../fixtures'

const scenario = scenarioFor(test, 'record-sharing')
const AGREEMENT = tableRef('Shr Agreement')
const NORTH = 'VA-1'
const SOUTH = 'VA-2'
type CreateUser = (spec: { email?: string; roles?: string[]; fullName?: string }) => Promise<TestClient>
type Who = TestClient & { user: string }

/** Two agreements, those who edit and those who only view them by role, and two people with neither. */
async function world(admin: TestClient, createUser: CreateUser) {
  await makeTable(admin, { name: AGREEMENT.name, id_pattern: 'prompt', title_column: 'title',
    columns: ['title', 'notes', { column_name: 'rate', column_type: 'Data', tier: 'restricted' }] })
  await admin.post(AGREEMENT.url, { row_id: NORTH, title: 'Northline', notes: 'First draft', rate: '12%' })
  await admin.post(AGREEMENT.url, { row_id: SOUTH, title: 'Southgate' })
  // Every column: a basic grant, and one that reaches the rest on top of it.
  for (const [role, more] of [['Shr Editor', { can_write: true }], ['Shr Viewer', {}]] as const)
    for (const tier of ['basic', 'restricted'])
      await grantRole(admin, { table: AGREEMENT.name, role, can_read: true, ...more, tier })
  await grantRole(admin, { table: AGREEMENT.name, role: 'Shr Basic', can_read: true })
  // A person shares with people they can look up.
  await grantRole(admin, { table: 'Person', role: 'Shr People', can_read: true })
  const person = (name: string, ...roles: string[]) =>
    createUser({ email: `${name.toLowerCase()}@share.example.test`, fullName: name, roles: [...roles, 'Shr People'] }) as Promise<Who>
  return { person, suresh: await person('Suresh'), divya: await person('Divya') }
}
const shares = (as: TestClient, id = NORTH) => as.get<RecordShares>(`/api/shares/${encodeURIComponent(AGREEMENT.name)}/${id}`)
const share = (as: TestClient, to: Who, may: 'view' | 'edit' = 'view', ends_on: string | null = null) =>
  as.post<{ id: string }>('/api/shares', { table: AGREEMENT.name, row_id: NORTH, person: to.user, may, ends_on })
const open = (as: TestClient, id = NORTH) => as.get<Record<string, unknown>>(AGREEMENT.rowUrl(id))
const closed = (as: TestClient, id = NORTH) => expectRefused(as.get(AGREEMENT.rowUrl(id)), 403)

/** A comment and a private file on Northline. */
async function comments(admin: TestClient) {
  await admin.post('/api/save_row', { table: 'Comment', row: { ref_table: AGREEMENT.name, ref_name: NORTH, content: 'Clause 7 needs a look' } })
  const form = new FormData()
  form.append('file', new File(['terms'], 'terms.txt', { type: 'text/plain' }))
  for (const [k, v] of [['is_private', '1'], ['ref_table', AGREEMENT.name], ['ref_name', NORTH]]) form.append(k!, v!)
  const { file_url } = await (await admin.fetch('/api/upload_file', { method: 'POST', body: form })).json() as { file_url: string }
  return file_url
}
const listed = async (as: TestClient, table: string) =>
  (await as.get<{ data: unknown[] }>(tableRef(table).listUrl({ filters: [['ref_table', '=', AGREEMENT.name], ['ref_name', '=', NORTH]] }))).data.length
const activity = (as: TestClient) => as.fetch(`/api/activity/${encodeURIComponent(AGREEMENT.name)}/${NORTH}`)
/** Comments, files and history may be listed by anyone; what each lists follows the record. */
async function mayListThem(admin: TestClient) {
  for (const table of ['Comment', 'File', 'Version']) await grantRole(admin, { table, role: 'Shr People', can_read: true })
}
async function nothingOpens(as: TestClient, address: string) {
  await closed(as)
  expect(await listed(as, 'Comment')).toBe(0)
  expect(await listed(as, 'File')).toBe(0)
  expect(await listed(as, 'Version')).toBe(0)
  await expectStatus(await as.fetch(address), 403)
  expect((await activity(as)).status).toBe(403)
}

describe('record-sharing', () => {
  scenario('Ask a colleague about an agreement', async ({ admin, createUser }, step) => {
    let user!: Who, suresh!: Who
    await step(/which Suresh cannot open/, async () => {
      const w = await world(admin, createUser)
      suresh = w.suresh
      user = await w.person('Lakshmi', 'Shr Editor')
      for (const id of [NORTH, SOUTH]) await closed(suresh, id)
    })
    await step(/shares "Northline" with Suresh to view/, () => share(user, suresh))
    await step(/Suresh opens "Northline" and sees/, async () => {
      expect(await open(suresh)).toMatchObject({ title: 'Northline', rate: '12%' })
      expect((await shares(suresh)).mine).toMatchObject({ may: 'view', shared_by: user.user, shared_by_name: 'Lakshmi', ends_on: null })
    })
    await step('Suresh is notified', async () =>
      expect(await sql`select subject, ref_name from notification_log where for_user = ${suresh.user}`)
        .toEqual([{ subject: 'Lakshmi shared “Northline” with you', ref_name: NORTH }]))
    await step('Suresh cannot open "Southgate"', () => closed(suresh, SOUTH))
  })

  scenario('Shared to edit', async ({ admin, createUser }, step) => {
    let user!: Who, suresh!: Who
    await step(/may edit the agreement/, async () => {
      const w = await world(admin, createUser)
      suresh = w.suresh
      user = await w.person('Lakshmi', 'Shr Editor')
      await closed(suresh)
    })
    await step(/shares it with Suresh to edit/, () => share(user, suresh, 'edit'))
    await step('Suresh changes its notes', async () => {
      await patchDoc(suresh, AGREEMENT.rowUrl(NORTH), { updated_at: (await open(suresh)).updated_at, notes: 'Clause 7 looks fine' })
      expect((await open(user)).notes).toBe('Clause 7 looks fine')
    })
  })

  scenario('Shared by someone who only views it', async ({ admin, createUser }, step) => {
    let user!: Who, suresh!: Who, refusal: unknown
    await step(/can view the agreement/, async () => {
      const w = await world(admin, createUser)
      suresh = w.suresh
      user = await w.person('Lakshmi', 'Shr Viewer')
      expect((await shares(user)).may_give).toBe('view')
    })
    await step(/tries to share it with Suresh to edit/, async () => { refusal = await share(user, suresh, 'edit').catch((e: unknown) => e) })
    await step(/told they can share it only for viewing/, () =>
      expect(refusal).toMatchObject({ status: 403, message: expect.stringContaining('only for viewing') }))
    await step('Suresh cannot open it', () => closed(suresh))
  })

  scenario('Part of the agreement is hidden', async ({ admin, createUser }, step) => {
    let user!: Who, suresh!: Who, refusal: unknown
    await step(/whose rate is hidden from the user/, async () => {
      const w = await world(admin, createUser)
      suresh = w.suresh
      user = await w.person('Lakshmi', 'Shr Basic')
      expect(await open(user)).not.toHaveProperty('rate')
    })
    await step(/tries to share it with Suresh to view/, async () => { refusal = await share(user, suresh).catch((e: unknown) => e) })
    await step(/told that part of it is hidden/, async () => {
      expect(refusal).toMatchObject({ status: 403, message: expect.stringContaining('hidden from you') })
      expect(await shares(user)).toMatchObject({ may_give: null, why: expect.stringContaining('hidden from you') })
    })
    await step('Suresh cannot open it', () => closed(suresh))
  })

  scenario('Suresh cannot pass it on', async ({ admin, createUser }, step) => {
    let suresh!: Who, divya!: Who, tried: unknown
    await step(/shared the agreement "Northline" with Suresh to edit/, async () => {
      const w = await world(admin, createUser)
      ;({ suresh, divya } = w)
      await share(await w.person('Lakshmi', 'Shr Editor'), suresh, 'edit')
    })
    await step(/Suresh tries to share it with Divya/, async () => { tried = await share(suresh, divya).catch((e: unknown) => e) })
    await step('Suresh is refused', async () => {
      expect(tried).toMatchObject({ status: 403 })
      expect(await shares(suresh)).toMatchObject({ may_give: null, shares: [], already: [] })
    })
    await step('Divya cannot open it', () => closed(divya))
  })

  scenario('One share on the agreement', async ({ admin, createUser }, step) => {
    let user!: Who, colleague!: Who, suresh!: Who, seen!: RecordShares
    await step(/shared the agreement "Northline" with Suresh to view/, async () => {
      const w = await world(admin, createUser)
      suresh = w.suresh
      user = await w.person('Lakshmi', 'Shr Editor')
      colleague = await w.person('Meena', 'Shr Viewer')
      await share(user, suresh)
    })
    await step(/a colleague who can open "Northline" looks/, async () => { seen = await shares(colleague) })
    await step(/they see Suresh, viewing only, shared by the user/, () =>
      expect(seen.shares).toEqual([expect.objectContaining({ person: suresh.user, name: 'Suresh', may: 'view', shared_by_name: 'Lakshmi', may_change: false })]))
    await step(/the history of "Northline" says/, async () => {
      const { versions } = await (await activity(colleague)).json() as { versions: { author_name: string; data: { sharing?: unknown } }[] }
      expect(versions.filter((v) => v.data.sharing)).toEqual([expect.objectContaining({ author_name: 'Lakshmi',
        data: expect.objectContaining({ sharing: { action: 'shared', person: suresh.user, person_name: 'Suresh', may: 'view', ends_on: null } }) })])
    })
  })

  scenario('Suresh no longer opens the agreement', async ({ admin, createUser }, step) => {
    let user!: Who, suresh!: Who, id = '', address = ''
    await step(/which has a comment and a file/, async () => {
      const w = await world(admin, createUser)
      suresh = w.suresh
      user = await w.person('Lakshmi', 'Shr Editor')
      await mayListThem(admin)
      address = await comments(admin)
      ;({ id } = await share(user, suresh))
    })
    try {
      await step(/Suresh has opened it, its comment and its file/, async () => {
        await open(suresh)
        expect([await listed(suresh, 'Comment'), await listed(suresh, 'File')]).toEqual([1, 1])
        // The address in hand is the file's own, checked each time, not one that works by itself.
        expect(await suresh.get(`/api/signed_url?file_url=${encodeURIComponent(address)}`)).toEqual({ signed_url: address })
        await expectStatus(await suresh.fetch(address), 200)
      })
      await step('the user takes the share back', () => user.delete(`/api/shares/${id}`))
      await step(/Suresh cannot open "Northline", its comment, its file or its history/, () => nothingOpens(suresh, address))
    } finally { await deleteStored(address).catch(() => {}) }
  })

  scenario('Someone who only views it takes back only their own', async ({ admin, createUser }, step) => {
    let user!: Who, suresh!: Who, divya!: Who, mine = '', theirs = ''
    await step(/can view the agreement/, async () => {
      const w = await world(admin, createUser)
      ;({ suresh, divya } = w)
      user = await w.person('Lakshmi', 'Shr Viewer')
      mine = (await share(user, suresh)).id
      theirs = (await share(await w.person('Meena', 'Shr Viewer'), divya)).id
    })
    await step(/a colleague shared it with Divya/, async () => { await open(suresh); await open(divya) })
    await step('the user takes back both shares', async () => {
      await user.delete(`/api/shares/${mine}`)
      await expectRefused(user.delete(`/api/shares/${theirs}`), 403)
    })
    await step('Suresh cannot open "Northline"', () => closed(suresh))
    await step('Divya still can', () => open(divya).then((row) => expect(row.title).toBe('Northline')))
  })

  scenario('The day after the last day', async ({ admin, createUser }, step) => {
    let suresh!: Who, address = ''
    const itIs = (day: string) => sql.unsafe(`create or replace function featherbase.instance_today() returns date language sql stable as $$ select date '${day}' $$`)
    await step(/to view until 31-Dec-2026/, async () => {
      const w = await world(admin, createUser)
      suresh = w.suresh
      await mayListThem(admin)
      address = await comments(admin)
      await itIs('2026-12-22')
      await share(await w.person('Lakshmi', 'Shr Editor'), suresh, 'view', '2026-12-31')
    })
    try {
      await step('it is 31-Dec-2026', () => itIs('2026-12-31'))
      await step('Suresh opens "Northline"', async () => {
        expect((await open(suresh)).title).toBe('Northline')
        expect((await shares(suresh)).mine).toMatchObject({ ends_on: '2026-12-31' })
        await expectStatus(await suresh.fetch(address), 200)
      })
      await step('it is 01-Jan-2027', () => itIs('2027-01-01'))
      await step(/Suresh cannot open "Northline", its comment, its file or its history/, () => nothingOpens(suresh, address))
    } finally { await deleteStored(address).catch(() => {}) }
  })
})
