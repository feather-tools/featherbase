// #1867: finding a list's rows by their tags: what the screen decides, grouped by what the person is doing, in the
// kit's list (TableList, on an app's page) and in the Admin's. An ordinary day with it is tours/tags.tour.ts; which rows
// carry a tag, who may know, and the numbers are the server's (its tags.test.ts and
// scenarios/assignments-tags-and-rules.test.ts).
import { cleanup, render, screen } from '@testing-library/react'
import type { TestClient } from 'feather-testing-postgres'
import { afterEach, beforeEach, describe, vi } from 'vitest'
import { PlatformProvider, TableList, Tags, forgetPlatformReads, pageCalls, signPageCallsAs, type TableListShape } from '@featherbase/ui-kit'
import { sql } from '../../server/src/db'
import { bridgeRealtime } from './realtime-bridge'
import { byTestId, expect, onScreen, renderSession, test, type Session } from './pg-test'

// From the first test on: a page that could not connect waits longer and longer before it tries again.
let stopBridge: () => void
beforeEach(() => { stopBridge = bridgeRealtime() })
afterEach(() => {
  cleanup()
  stopBridge()
  vi.unstubAllGlobals()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  forgetPlatformReads()
  history.replaceState(null, '', '/')
})

// ---- the words of this page ----
/** These rows and no others, each with what shows beside its name. */
const lists = (s: Session, ...rows: string[]) => s.until(`the rows are ${rows.join(' / ')}`, () => {
  const now = [...document.querySelectorAll('[data-testid="list-rows"] tr[data-row-id]')].map((row) => row.textContent!.trim()).sort()
  return JSON.stringify(now) === JSON.stringify([...rows].sort())
})
const TAGS = 'section[aria-label="Tags"]'
/** Quick Filter's list of tags, from its first line to its last, each tag with its number; the picked ones marked. */
const counts = (s: Session, ...lines: string[]) => s.until(`the tags are ${lines.join(' / ')}`, () =>
  JSON.stringify([...document.querySelectorAll(`${TAGS} [aria-pressed]`)].map((b) => `${b.getAttribute('aria-pressed') === 'true' ? '✓' : ''}${b.getAttribute('aria-label')}`)) === JSON.stringify(lines))
const pick = (s: Session, tag: string) => s.within(TAGS, (list) => list.click(tag))
const chips = (s: Session, ...words: string[]) => s.until(`the chips are ${words.join(' / ')}`, () =>
  JSON.stringify([...document.querySelectorAll('[data-testid="filter-chip"]')].map((c) => c.firstElementChild!.textContent)) === JSON.stringify(words))
/** The page hears of changes made elsewhere. */
const listens = (s: Session) => s.until('the page listens to the list', () => (document.documentElement.dataset.realtimeChannels ?? '').includes('list:Customer'))
/** Every other list has come, and there is none of tags. */
const hasNoTags = async (s: Session) => { await s.within('section[aria-label="Customer"]', (own) => own.assertText('of')); expect(document.querySelector(TAGS)).toBeNull() }

/** Customers, each with its tags. */
async function customers(admin: TestClient, rows: Record<string, string[]>) {
  await admin.post('/api/table_def', { name: 'Customer', id_pattern: 'prompt', title_column: 'title', columns: [{ column_name: 'title', column_type: 'Data', in_list_view: true }] })
  for (const [row_id, tags] of Object.entries(rows)) {
    await admin.post('/api/save_row', { table: 'Customer', row: { row_id, title: row_id } })
    for (const tag of tags) await admin.post('/api/tags', { table: 'Customer', row_id, tag })
  }
}
const THREE = { Asha: ['urgent', 'visit'], Bala: ['urgent'], Chitra: ['later'], Deepa: [] }
const onApp = (as: TestClient, shape: TableListShape = {}) => {
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={{ ...pageCalls }}><TableList table="Customer" {...shape} /></PlatformProvider>)
  return onScreen()
}
// In an object: a Session that is awaited runs, and answers nothing.
const PLACES: [where: string, open: (as: TestClient) => Promise<{ session: Session }>][] = [
  ["an app's page", async (as) => ({ session: onApp(as) })],
  ['the Admin', (as) => renderSession('/featherbase/admin/table/customer', as)],
]

const rename = async (admin: TestClient) => {
  const { data: [tag] } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(`/api/table/Tag?fields=${encodeURIComponent('["row_id","updated_at"]')}&filters=${encodeURIComponent('[["ref_table","=","Customer"],["tag","=","urgent"]]')}`)
  await admin.post('/api/save_row', { table: 'Tag', row: { ...tag, tag: 'very urgent' } })
}

describe.for(PLACES)('On %s', ([, open]) => {
  test('a row shows its tags beside its name, and those picked in Quick Filter leave the rows that carry any of them', async ({ admin }) => {
    await customers(admin, THREE)
    const { session: s } = await open(admin)
    await lists(s, 'Ashaurgentvisit', 'Balaurgent', 'Chitralater', 'Deepa')
    await counts(s.clickButton('Quick Filter'), 'urgent 2', 'later 1', 'visit 1')
    await chips(lists(pick(s, 'visit'), 'Ashaurgentvisit'), 'Tags: visit')
    await chips(lists(pick(s, 'later'), 'Ashaurgentvisit', 'Chitralater'), 'Tags: visit', 'Tags: later')
    await counts(s, '✓later 1', '✓visit 1', 'urgent 2')
    await lists(pick(s, 'visit'), 'Chitralater')
  })

  test('clicking a tag on a row makes it the only one picked, and leaves the other filters', async ({ admin }) => {
    await customers(admin, THREE)
    await admin.put('/api/user_settings/Customer', { filters: [['row_id', '!=', 'Bala'], ['row_id', 'tagged', ['visit', 'later']]] })
    const { session: s } = await open(admin)
    await lists(s, 'Ashaurgentvisit', 'Chitralater')
    await chips(lists(s.clickButton('Show rows tagged urgent'), 'Ashaurgentvisit'), 'Row ID != Bala', 'Tags: urgent')
  })

  test('tags come into Quick Filter without a reload once a row has one, and its numbers follow', async ({ admin }) => {
    await customers(admin, { Asha: [], Bala: [] })
    const { session: s } = await open(admin)
    await hasNoTags(listens(s.clickButton('Quick Filter')))
    await admin.post('/api/tags', { table: 'Customer', row_id: 'Asha', tag: 'urgent' })
    await counts(lists(s, 'Ashaurgent', 'Bala'), 'urgent 1')
  })

  test('a list kept from before a tag was renamed finds its rows, and says the new word on its chip and in Quick Filter', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'], Bala: [] })
    await rename(admin)
    await admin.put('/api/user_settings/Customer', { filters: [['row_id', 'tagged', ['urgent']]] })
    const { session: s } = await open(admin)
    await chips(lists(s, 'Ashavery urgent'), 'Tags: very urgent')
    await counts(s.clickButton('Quick Filter'), '✓very urgent 1')
    await lists(pick(s, 'very urgent'), 'Ashavery urgent', 'Bala')
  })

  test('an open list shows the new word without a reload', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'], Bala: [] })
    const { session: s } = await open(admin)
    await listens(lists(s.clickButton('Show rows tagged urgent'), 'Ashaurgent'))
    await rename(admin)
    await chips(lists(s, 'Ashavery urgent'), 'Tags: very urgent')
  })
})

/** Asha carries 500 tags, and Bala one more: past what the server sends at once. */
async function manyTags(admin: TestClient) {
  await customers(admin, { Asha: [], Bala: ['rare 2998'] })
  await sql`insert into tag (row_id, ref_table, tag, tag_key) select 'a' || n, 'Customer', 'a ' || n, 'a' || n from generate_series(1, 500) n`
  await sql`insert into tag_link (ref_table, ref_name, tag_id) select 'Customer', 'Asha', 'a' || n from generate_series(1, 500) n`
}

describe('Finding a tag by typing', () => {
  test('one far down the list is found, however it is spelled', async ({ admin }) => {
    await manyTags(admin)
    const s = onApp(admin).clickButton('Quick Filter')
    await counts(s.fillIn('Find in Tags', 'Rare-2998'), 'rare 2998 1')
    await lists(pick(s, 'rare 2998'), 'Balarare 2998')
  })

  test('"+ Tag" finds it too, and does not offer it as a new one', async ({ admin }) => {
    await manyTags(admin)
    localStorage.setItem('fc_token', admin.token!)
    signPageCallsAs({ storedSignIn: true })
    render(<PlatformProvider calls={{ ...pageCalls }}><Tags table="Customer" row="Asha" /></PlatformProvider>)
    await onScreen().clickButton('Tag').fillIn('Find or add a tag', 'rare 2998').within('[role="listbox"]', (list) => list.assertExactText('rare 29981'))
  })
})

describe('What a row and a page show', () => {
  test('past two tags the rest are counted, and named on hover', async ({ admin }) => {
    await customers(admin, { Asha: ['a', 'b', 'c', 'd'] })
    await onApp(admin).within(byTestId('row-tags'), (tags) => tags.assertText('+2').within('[title="c, d"]', (rest) => rest.assertText('+2')))
  })

  test('where tags are switched off Quick Filter has none, and the tags the rows have still show', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'] })
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'Customer', property: 'enable_tags', value: 'false' } })
    await hasNoTags(lists(onApp(admin), 'Ashaurgent').clickButton('Quick Filter'))
  })

  test('an app\'s page may leave tags out of its list', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'] })
    await hasNoTags(lists(onApp(admin, { without: ['tags'] }), 'Asha').clickButton('Quick Filter'))
  })

  test('a list with nothing else to pick by has Quick Filter once it has tags', async ({ admin }) => {
    // Its rows are named by their own ids, so they are not a list to pick from.
    await admin.post('/api/table_def', { name: 'Customer', id_pattern: 'field:title', title_column: 'title', columns: [{ column_name: 'title', column_type: 'Data', in_list_view: true }] })
    await admin.post('/api/save_row', { table: 'Customer', row: { title: 'Asha' } })
    await listens(lists(onApp(admin), 'Asha'))
    expect(screen.queryByRole('button', { name: 'Quick Filter' })).not.toBeInTheDocument()
    await admin.post('/api/tags', { table: 'Customer', row_id: 'Asha', tag: 'urgent' })
    await counts(lists(onScreen(), 'Ashaurgent').clickButton('Quick Filter'), 'urgent 1')
  })
})
