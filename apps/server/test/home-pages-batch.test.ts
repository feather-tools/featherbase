// #1975: GET /api/home_pages decides which links a person sees by whether they may read each linked Table. It asked
// per Table: whose view it is, its access policy, the person's grants on it. It now reads those for all linked Tables
// together and judges each as before, so what it asks does not grow with the links, and nobody's links change.
import { describe, expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { sql } from '../src/db'
import { retireDoc } from '../src/document'
import { hasPermission } from '../src/permissions'
import { storedTable } from '../src/views'
import { QueryCount, countingQueries } from '../src/query-count'
import { atMostQueries, grantRole, makeTable } from './fixtures'

const LONG = 120_000
const READER = 'Hb Reader'
const MEMBER = 'Hb Member'
const PAGE = 'hb-links'

interface Page { row_id: string; cards: { links: { link_to: string }[] }[]; shortcuts: { link_to: string }[] }
const pages = async (client: TestClient) => (await client.get<{ pages: Page[] }>('/api/home_pages')).pages
const linksOf = (page: Page | undefined) => (page?.cards ?? []).flatMap((card) => card.links.map((link) => link.link_to))

/** Tables of each kind a link can lead to, all linked from one page: granted or not, under an access policy that admits
 *  the reader or does not, a Table only its creator's rows are read in, and views of them. */
async function site(admin: TestClient) {
  const table = (name: string, more: Record<string, unknown> = {}) => makeTable(admin, { name, module: 'Hb Mod', columns: ['title'], ...more })
  const view = (name: string, of: string) => admin.post('/api/table_def', { name, kind: 'view', view_of: of, view_filters: [['title', '=', 'x']] })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: MEMBER } })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Hb Outsider' } })
  await table('Hb Granted')
  await table('Hb Not Granted')
  await table('Hb Admits', { access_policy: { version: 1, roles: [MEMBER] } })
  await table('Hb Shuts Out', { access_policy: { version: 1, roles: ['Hb Outsider'] } })
  await table('Hb Own Rows')
  await view('Hb Granted View', 'Hb Granted')
  await view('Hb Not Granted View', 'Hb Not Granted')
  await view('Hb Admits View', 'Hb Admits')
  await view('Hb Shuts Out View', 'Hb Shuts Out')
  await grantRole(admin, { role: READER, table: ['Hb Granted', 'Hb Admits', 'Hb Shuts Out'], can_read: true })
  await grantRole(admin, { role: READER, table: 'Hb Own Rows', can_read: true, own_rows_only: true })
  const names = ['Hb Granted', 'Hb Not Granted', 'Hb Admits', 'Hb Shuts Out', 'Hb Own Rows', 'Hb Granted View', 'Hb Not Granted View',
    'Hb Admits View', 'Hb Shuts Out View']
  await admin.post('/api/save_row', { table: 'Home Page', row: { row_id: PAGE, label: 'Links',
    links: [...names, 'Person'].map((link_to) => ({ label: link_to, type: 'Link', link_to })),
    shortcuts: JSON.stringify(names.map((link_to) => ({ label: link_to, type: 'table', link_to }))) } })
  return names
}

/** Each kind of person the links differ for. */
async function people(admin: TestClient, createUser: CreateUserFn) {
  const lostRole = await createUser({ email: 'hb-lost@example.test', roles: [READER, MEMBER] })
  await sql`delete from has_role where parent = ${lostRole.user!} and role = ${READER}`
  return {
    administrator: admin,
    'a System Manager': await createUser({ email: 'hb-manager@example.test', roles: ['System Manager'] }),
    'a reader the policies admit': await createUser({ email: 'hb-member@example.test', roles: [READER, MEMBER] }),
    'a reader they do not admit': await createUser({ email: 'hb-reader@example.test', roles: [READER] }),
    'someone admitted with no grant': await createUser({ email: 'hb-admitted@example.test', roles: [MEMBER] }),
    'someone with no role': await createUser({ email: 'hb-nobody@example.test', roles: [] }),
    'someone whose role was taken away': lostRole,
  }
}

describe('the links a person sees on the home pages', () => {
  test('are the Tables they may read, judged one at a time, for each kind of person and on every page', async ({ admin, createUser }) => {
    await site(admin)
    const everyLink = await pages(admin)
    for (const [who, client] of Object.entries(await people(admin, createUser))) {
      const theirs = await pages(client)
      for (const page of everyLink) {
        const may = async (table: string) => client === admin || hasPermission(client.user!, await storedTable(table), 'read')
        const expected = { links: [] as string[], shortcuts: [] as string[] }
        for (const table of linksOf(page)) if (await may(table)) expected.links.push(table)
        for (const { link_to } of page.shortcuts) if (await may(link_to)) expected.shortcuts.push(link_to)
        const got = theirs.find((p) => p.row_id === page.row_id)
        expect({ who, page: page.row_id, links: linksOf(got), shortcuts: (got?.shortcuts ?? []).map((s) => s.link_to) })
          .toEqual({ who, page: page.row_id, ...expected })
      }
    }
  }, LONG)

  test('named, for the page that links to one of each kind', async ({ admin, createUser }) => {
    const names = await site(admin)
    const all = await people(admin, createUser)
    const seen = async (who: keyof typeof all) => linksOf((await pages(all[who])).find((p) => p.row_id === PAGE))
    expect(await seen('administrator')).toEqual([...names, 'Person'])
    expect(await seen('a System Manager')).toEqual(['Hb Granted', 'Hb Not Granted', 'Hb Own Rows', 'Hb Granted View', 'Hb Not Granted View', 'Person'])
    expect(await seen('a reader the policies admit')).toEqual(['Hb Granted', 'Hb Admits', 'Hb Own Rows', 'Hb Granted View', 'Hb Admits View'])
    expect(await seen('a reader they do not admit')).toEqual(['Hb Granted', 'Hb Own Rows', 'Hb Granted View'])
    expect(await seen('someone admitted with no grant')).toEqual([])
    expect(await seen('someone with no role')).toEqual([])
    expect(await seen('someone whose role was taken away')).toEqual([])
  }, LONG)

  // A Role row may be retired, and who holds it is not read through that (heldRoleRows): it still counts, today.
  // Pinned as it is: the links stay what one Table at a time says.
  test('someone whose only role is a retired Role row sees the Tables they may read, judged one at a time', async ({ admin, createUser }) => {
    await site(admin)
    const holder = await createUser({ email: 'hb-retired-role@example.test', roles: [READER] })
    await retireDoc('Role', READER, 'no longer used')
    expect(await sql`select retired_at is not null as retired from role where row_id = ${READER}`).toEqual([{ retired: true }])
    const everyLink = await pages(admin)
    const theirs = await pages(holder)
    for (const page of everyLink) {
      const expected: string[] = []
      for (const table of linksOf(page)) if (await hasPermission(holder.user!, await storedTable(table), 'read')) expected.push(table)
      expect({ page: page.row_id, links: linksOf(theirs.find((p) => p.row_id === page.row_id)) }).toEqual({ page: page.row_id, links: expected })
    }
    expect(linksOf(theirs.find((p) => p.row_id === PAGE))).toEqual(['Hb Granted', 'Hb Own Rows', 'Hb Granted View'])
  }, LONG)

  test('a grant taken away is gone from the very next answer', async ({ admin, createUser }) => {
    await site(admin)
    const reader = await createUser({ email: 'hb-next@example.test', roles: [READER] })
    const seen = async () => linksOf((await pages(reader)).find((p) => p.row_id === PAGE))
    expect(await seen()).toEqual(['Hb Granted', 'Hb Own Rows', 'Hb Granted View'])
    await sql`delete from permission where ref_table = 'Hb Granted' and role = ${READER}`
    expect(await seen()).toEqual(['Hb Own Rows'])
  }, LONG)
})

describe('what the home pages ask of the database', () => {
  const asks = async (call: () => Promise<unknown>) => {
    const count = new QueryCount()
    await countingQueries(count, async () => await call())
    return count.queries
  }

  test('does not grow with the linked Tables: the same for a site with eight more', async ({ admin, createUser }) => {
    await site(admin)
    const reader = await createUser({ email: 'hb-count@example.test', roles: [READER, MEMBER] })
    const call = () => pages(reader)
    await call()
    const small = await asks(call)

    const more = Array.from({ length: 8 }, (_, n) => `Hb More ${n + 1}`)
    for (const name of more) await makeTable(admin, { name, module: 'Hb Mod', columns: ['title'] })
    await grantRole(admin, { role: READER, table: more, can_read: true })
    await call()
    const linked = (await atMostQueries(HOME_PAGES_ASK, call)).flatMap(linksOf)
    expect(linked).toEqual(expect.arrayContaining(more))
    expect(await asks(call)).toBe(small)
  }, LONG)
})
// It asked 297 with the nine Tables above and 329 with eight more.
const HOME_PAGES_ASK = 14
