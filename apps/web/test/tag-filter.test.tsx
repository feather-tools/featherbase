// #1867: finding a list's rows by their tags: what the screen decides, grouped by what the person is doing, in the
// kit's list (TableList, on an app's page) and in the Admin's. An ordinary day with it is tours/tags.tour.ts; which rows
// carry a tag, who may know, and which tags are offered are the server's (its tags.test.ts and
// scenarios/assignments-tags-and-rules.test.ts).
import { cleanup, render, screen } from '@testing-library/react'
import type { TestClient } from 'feather-testing-postgres'
import { afterEach, describe } from 'vitest'
import { PlatformProvider, TableList, forgetPlatformReads, pageCalls, signPageCallsAs, type TableListShape } from '@featherbase/ui-kit'
import { byTestId, expect, onScreen, renderSession, test, type Session } from './pg-test'

afterEach(() => {
  cleanup()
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
    // Each keeps its line, so that a second click never lands on another tag.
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

describe('Finding a tag by typing', () => {
  test('any spelling finds it, and a word that is no tag here does nothing', async ({ admin }) => {
    await customers(admin, { Asha: ['Follow up'], Bala: ['urgent'] })
    const s = onApp(admin)
    await offers(s.clickButton('Tags'), 'Follow up1', 'urgent1')
    await s.fillIn(FIND, 'nobody').pressKey('Enter').assertText('No tag matches.').assertValue(FIND, 'nobody')
    expect(screen.queryByTestId('filter-chips')).not.toBeInTheDocument()
    await lists(s.fillIn(FIND, 'follow-UP').pressKey('Enter'), 'AshaFollow up')
  })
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
