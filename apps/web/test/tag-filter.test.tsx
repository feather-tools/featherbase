// #1867: finding a list's rows by their tags: what the screen decides, grouped by what the person is doing, in the
// kit's list (TableList, on an app's page) and in the Admin's. An ordinary day with it is tours/tags.tour.ts; which rows
// carry a tag, who may know, and which tags are offered are the server's (its tags.test.ts and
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
const FIND = 'Find a tag'
/** These rows and no others, each with what shows beside its name. */
const lists = (s: Session, ...rows: string[]) => s.until(`the rows are ${rows.join(' / ')}`, () => {
  const now = [...document.querySelectorAll('[data-testid="list-rows"] tr[data-row-id]')].map((row) => row.textContent!.trim()).sort()
  return JSON.stringify(now) === JSON.stringify([...rows].sort())
})
/** The open list, from its first line to its last, each tag with its number. */
const offers = (s: Session, ...lines: string[]) => s.within('[role="listbox"]', (list) => list.assertExactText(lines.join('')))
/** The page hears of changes made elsewhere. */
const listens = (s: Session) => s.until('the page listens to the list', () => (document.documentElement.dataset.realtimeChannels ?? '').includes('list:Customer'))
const pick = (s: Session, tag: string) => s.within('[role="listbox"]', (list) => list.click(tag))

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

describe.for(PLACES)('On %s', ([, open]) => {
  test('a row shows its tags beside its name, and picking two leaves the rows that carry both, until one is taken off', async ({ admin }) => {
    await customers(admin, THREE)
    const { session: s } = await open(admin)
    await lists(s, 'Ashaurgentvisit', 'Balaurgent', 'Chitralater', 'Deepa')
    await offers(s.clickButton('Tags'), 'urgent2', 'later1', 'visit1')
    await lists(pick(s, 'urgent'), 'Ashaurgentvisit', 'Balaurgent')
    // Nothing moves under the pointer: what no row left carries stays on its line, at 0.
    await offers(s, 'urgent2', 'later0', 'visit1')
    await lists(pick(s, 'visit'), 'Ashaurgentvisit')
    await lists(s.clickButton('Remove Tag visit filter'), 'Ashaurgentvisit', 'Balaurgent')
  })

  test('clicking a tag on a row finds the others with it, and it is said as a filter', async ({ admin }) => {
    await customers(admin, { Bala: ['urgent'], Chitra: ['later'], Deepa: [] })
    const { session: s } = await open(admin)
    await lists(s.clickButton('Show rows tagged urgent'), 'Balaurgent')
    await s.within(byTestId('filter-chips'), (chips) => chips.assertText('Tag: urgent'))
  })
})

describe.for(PLACES)('On %s, the tags offered are those of the rows shown', ([, open]) => {
  test('of retired rows only where Status shows them', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'], Bala: ['urgent', 'gone'] })
    await admin.post('/api/table/Customer/Bala:retire', { reason: 'Done with' })
    const { session: s } = await open(admin)
    await offers(lists(s, 'Ashaurgent').clickButton('Tags'), 'urgent1')
    await offers(s.clickButton('All').clickButton('Tags'), 'urgent2', 'gone1')
    await offers(s.clickButton('Retired').clickButton('Tags'), 'gone1', 'urgent1')
  })
})

describe('What the list offers', () => {
  test("a page's own conditions hold for the tags offered too", async ({ admin }) => {
    await customers(admin, THREE)
    await offers(onApp(admin, { where: [['row_id', '!=', 'Asha']] }).clickButton('Tags'), 'later1', 'urgent1')
  })

  test('ticking a tag moves no line; the next opening has the ticked ones first, and none at 0', async ({ admin }) => {
    await customers(admin, { Asha: ['one', 'two'], Bala: ['one', 'two'], Chitra: ['later'] })
    const s = onApp(admin)
    await offers(s.clickButton('Tags'), 'one2', 'two2', 'later1')
    await offers(pick(s, 'two'), 'one2', 'two2', 'later0')
    await offers(s.clickButton('Tags').clickButton('Tags'), 'two2', 'one2')
  })

  // Ticking a tag found by typing empties the box, so the whole list is back under the pointer.
  test('a double click on a tag found by typing ticks that one, once', async ({ admin }) => {
    await customers(admin, { Asha: ['one', 'two'], Bala: ['one', 'two'] })
    const s = onApp(admin)
    await offers(s.clickButton('Tags').fillIn(FIND, 'two'), 'two2')
    await s.step('she double-clicks "two": a double click has no word of its own', ({ user }) => user.dblClick(screen.getByRole('option', { name: /two/ })))
    await s.assertValue(FIND, '').within(byTestId('filter-chips'), (chips) => chips.assertExactText('Tag: two✕Save As View'))
  })
})

/** Asha carries 500 tags, and Bala one more: past what the server sends at once. */
async function manyTags(admin: TestClient) {
  await customers(admin, { Asha: [], Bala: ['rare 2998'] })
  await sql`insert into tag (row_id, ref_table, tag, tag_key) select 'a' || n, 'Customer', 'a ' || n, 'a' || n from generate_series(1, 500) n`
  await sql`insert into tag_link (ref_table, ref_name, tag_id) select 'Customer', 'Asha', 'a' || n from generate_series(1, 500) n`
}

describe('Finding a tag by typing', () => {
  test('any spelling finds it, and a word that is no tag here does nothing', async ({ admin }) => {
    await customers(admin, { Asha: ['Follow up'], Bala: ['urgent'] })
    const s = onApp(admin)
    await offers(s.clickButton('Tags'), 'Follow up1', 'urgent1')
    await s.fillIn(FIND, 'nobody').pressKey('Enter').assertText('No tag matches.').assertValue(FIND, 'nobody')
    expect(screen.queryByTestId('filter-chips')).not.toBeInTheDocument()
    await lists(s.fillIn(FIND, 'follow-UP').pressKey('Enter'), 'AshaFollow up')
  })

  test('a tag past the most used ones is found all the same', async ({ admin }) => {
    await manyTags(admin)
    const s = onApp(admin).clickButton('Tags').fillIn(FIND, 'rare')
    await lists(pick(offers(s, 'rare 29981'), 'rare 2998'), 'Balarare 2998')
  })

  test('Enter pressed before the server has answered takes effect when it does', async ({ admin }) => {
    await manyTags(admin)
    const s = onApp(admin).clickButton('Tags').until('the tags are there', () => screen.queryAllByRole('option').length > 0)
    await lists(s.fillIn(FIND, 'Rare-2998').pressKey('Enter'), 'Balarare 2998')
  })

  test('"+ Tag" finds it too, and does not offer it as a new one', async ({ admin }) => {
    await manyTags(admin)
    localStorage.setItem('fc_token', admin.token!)
    signPageCallsAs({ storedSignIn: true })
    render(<PlatformProvider calls={{ ...pageCalls }}><Tags table="Customer" row="Asha" /></PlatformProvider>)
    await offers(onScreen().clickButton('Tag').fillIn('Find or add a tag', 'rare 2998'), 'rare 29981')
  })
})

describe.for(PLACES)('On %s, whether there is a Tags button', ([, open]) => {
  test('none where no row has a tag, and there without a reload once one has', async ({ admin }) => {
    await customers(admin, { Asha: [], Bala: [] })
    const { session: s } = await open(admin)
    await lists(s, 'Asha', 'Bala')
    expect(screen.queryByRole('button', { name: 'Tags' })).not.toBeInTheDocument()
    await listens(s)
    await admin.post('/api/tags', { table: 'Customer', row_id: 'Asha', tag: 'urgent' })
    await offers(lists(s, 'Ashaurgent', 'Bala').clickButton('Tags'), 'urgent1')
  })

  test('it stays while the list is narrowed by a tag no row has any more', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'] })
    const { session: s } = await open(admin)
    await lists(s.clickButton('Show rows tagged urgent'), 'Ashaurgent')
    await listens(s)
    await admin.delete('/api/tags/Customer/Asha/urgent')
    await s.assertText('No Rows Match These Filters')
    expect(screen.getByRole('button', { name: 'Tags' })).toBeInTheDocument()
  })
})

describe.for(PLACES)('On %s, after a tag is renamed', ([, open]) => {
  const rename = async (admin: TestClient) => {
    const { data: [tag] } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(`/api/table/Tag?fields=${encodeURIComponent('["row_id","updated_at"]')}&filters=${encodeURIComponent('[["ref_table","=","Customer"],["tag","=","urgent"]]')}`)
    await admin.post('/api/save_row', { table: 'Tag', row: { ...tag, tag: 'very urgent' } })
  }
  const saysNow = (s: Session) => s.within(byTestId('filter-chips'), (chips) => chips.assertText('Tag: very urgent').refuteText('Tag: urgent'))

  test('a list kept from before finds its rows and says the new word, on its chip and ticked in the menu, and it can be taken off', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'], Bala: [] })
    await rename(admin)
    await admin.put('/api/user_settings/Customer', { filters: [['row_id', 'tagged', 'urgent']] })
    const { session: s } = await open(admin)
    await saysNow(lists(s, 'Ashavery urgent'))
    await s.clickButton('Tags').within('[role="option"][aria-selected="true"]', (line) => line.assertExactText('very urgent1'))
    await lists(pick(s, 'very urgent'), 'Ashavery urgent', 'Bala')
  })

  test('an open list shows the new word without a reload', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'], Bala: [] })
    const { session: s } = await open(admin)
    await listens(lists(s.clickButton('Show rows tagged urgent'), 'Ashaurgent'))
    await rename(admin)
    await saysNow(lists(s, 'Ashavery urgent'))
  })
})

// why pretend server: the list must answer after the bar above it is drawn.
test('nothing in the bar moves when the list says there are tags: the button and what follows it hold their places, unseen', async ({ admin }) => {
  await customers(admin, { Asha: ['urgent'] })
  let answer!: () => void
  const answered = new Promise<void>((done) => { answer = done })
  localStorage.setItem('fc_token', admin.token!)
  signPageCallsAs({ storedSignIn: true })
  history.replaceState(null, '', `/?list.filters=${encodeURIComponent('[["row_id","=","Asha"]]')}`)
  const calls = { ...pageCalls, get: async <T,>(path: string) => { if (path.startsWith('/api/table/Customer?')) await answered; return pageCalls.get<T>(path) } }
  render(<PlatformProvider calls={calls}><TableList table="Customer" /></PlatformProvider>)
  const s = onScreen()
  await s.assertText('Add filter')
  const seen = () => !screen.getByTestId('after-tagged').classList.contains('invisible')
  expect(screen.getByTestId('after-tagged')).toContainElement(screen.getByTestId('filter-chips'))
  expect(screen.getByTestId('after-tagged')).toContainElement(screen.getByTestId('tag-filter'))
  expect(seen()).toBe(false)
  answer()
  await s.until('the bar is seen whole', seen)
  expect(screen.getByRole('button', { name: 'Tags' })).toBeInTheDocument()
})

describe('What a row and a page show', () => {
  test('past two tags the rest are counted, and named on hover', async ({ admin }) => {
    await customers(admin, { Asha: ['a', 'b', 'c', 'd'] })
    await onApp(admin).within(byTestId('row-tags'), (tags) => tags.assertText('+2').within('[title="c, d"]', (rest) => rest.assertText('+2')))
  })

  test('where tags are switched off there is no Tags button, and the tags the rows have still show', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'] })
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'Customer', property: 'enable_tags', value: 'false' } })
    await lists(onApp(admin), 'Ashaurgent')
    expect(screen.queryByRole('button', { name: 'Tags' })).not.toBeInTheDocument()
  })

  test('an app\'s page may leave tags out of its list', async ({ admin }) => {
    await customers(admin, { Asha: ['urgent'] })
    await lists(onApp(admin, { without: ['tags'] }), 'Asha')
    expect(screen.queryByRole('button', { name: 'Tags' })).not.toBeInTheDocument()
  })
})
