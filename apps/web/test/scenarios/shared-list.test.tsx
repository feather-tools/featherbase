// #1819: the one list on a page of the app "planner", which names its Table of Jobs and nothing else, against the
// in-process server, as a person with the app's roles. How it is drawn next to the record is for a real browser: jsdom
// has no layout.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, vi } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { Button, RecordList, ToastProvider, type TablePieces } from '@featherbase/ui-kit'
import { sql } from 'server/src/db'
import { tableRelation } from 'server/src/table-engine'
import { grantRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, onScreen } from '../pg-test'
import { gate, installApps, leaveApps, openPage } from '../saved-choice-page'
import { commentBox } from '../comment-box'
import { addTag, showsTags } from '../tag-line'

const scenario = scenarioFor(test, 'shared-list')
const JOBS = 'planner.job', LONG = { timeout: 15_000 }
const [FENCE, GATE] = ['Paint the fence', 'Fix the gate']

beforeEach(() => sessionStorage.clear())
afterEach(leaveApps)

const planner = (createUser: CreateUserFn, name = 'asha', roles = ['Planner']) => createUser({ email: `${name}@example.test`, roles })
/** Jobs by title and stage, in the order the list has them: a Table's own order is the last changed first. */
async function jobs(admin: TestClient, ...all: [title: string, stage?: string][]) {
  await installApps(admin, 'planner')
  for (const [i, [title, stage = 'Open']] of [...all.entries()].reverse()) await admin.post('/api/save_row', { table: JOBS, row: { row_id: `JOB-${i + 1}`, title, stage } })
}
const Jobs = (list: Partial<TablePieces>) => <ToastProvider><RecordList table={JOBS} {...list} /></ToastProvider>
async function open(as: TestClient, list: Partial<TablePieces> = {}, device = false) {
  openPage('planner', as, { page: <Jobs {...list} />, device })
  await screen.findByTestId('record-list', {}, LONG)
}
const job = (admin: TestClient, id: string) => admin.get<{ stage: string; updated_at: string }>(`/api/table/${JOBS}/${id}`)
const rows = () => screen.queryAllByTestId('row').map((row) => within(row).getAllByRole('link')[0]!.textContent)
const row = (title: string) => screen.getAllByTestId('row').find((row) => within(row).queryByRole('link', { name: title }))!
const click = (at: Element, detail = 1) => act(async () => { fireEvent.click(at, { detail }) })
const press = (key: string) => act(async () => { fireEvent.keyDown(document.body, { key }) })
const choose = async (name: string) => click(await screen.findByRole('menuitem', { name }))
/** What is open, by its heading. */
const opened = (where: 'beside' | 'beside-cards' | 'full-page', title: string) => waitFor(async () => expect(within(screen.getByTestId(where)).getByRole('heading', { name: title })).toBeInTheDocument(), LONG)
const layoutNow = () => ['table', 'board', 'cards'].find((layout) => screen.getByTestId(`layout-${layout}`).getAttribute('aria-pressed') === 'true')
async function drop(title: string, on: string) {
  const dataTransfer = { setData() {}, effectAllowed: '' }, tile = screen.getAllByTestId('tile').find((tile) => tile.textContent!.includes(title))!
  await act(async () => { fireEvent.dragStart(tile, { dataTransfer }) })
  await act(async () => { fireEvent.drop(screen.getByRole('region', { name: on }), { dataTransfer }) })
}

scenario('A page names a Table and gets its list', async ({ admin, createUser }, step) => {
  await step('the app "planner" with the Jobs "Paint the fence" and "Fix the gate"', () => jobs(admin, [FENCE], [GATE]))
  await step('the user opens a page that only names the Table', async () => open(await planner(createUser)))
  await step('the list shows both Jobs in a table without groups', async () => {
    expect(rows()).toEqual([FENCE, GATE])
    expect(screen.getByTestId('table')).toBeInTheDocument()
    expect(screen.queryByRole('rowheader')).toBeNull()
    expect(layoutNow()).toBe('table')
  })
  await step('it offers to group them by "Stage"', async () => {
    await click(screen.getByTestId('group-by'))
    expect((await screen.findAllByRole('menuitem')).map((x) => x.textContent)).toEqual(['None', 'Stage'])
  })
})

scenario('Group the Jobs by stage', async ({ admin, createUser }, step) => {
  await step('two Jobs in the stage "Open" and one in "Done"', () => jobs(admin, [FENCE], [GATE], ['Sweep the yard', 'Done']))
  await open(await planner(createUser))
  await step('the user groups the list by "Stage"', async () => { await click(screen.getByTestId('group-by')); await choose('Stage') })
  const groups = () => screen.getAllByTestId('group').map((group) => [group.getAttribute('aria-label'), within(group).getByTestId('count').textContent, within(group).getAllByTestId('row').length])
  await step('the group "Open" has 2 Jobs and the group "Done" has 1', () => expect(groups()).toEqual([['Open', '2', 2], ['Done', '1', 1]]))
  await step('the list says which Jobs are in each', () => expect(within(screen.getAllByTestId('group')[1]!).getByRole('link', { name: 'Sweep the yard' })).toBeInTheDocument())
})

scenario('Look through the Jobs from the keyboard', async ({ admin, createUser }, step) => {
  await step('the Jobs "Paint the fence" and "Fix the gate" in a list', () => jobs(admin, [FENCE], [GATE]))
  await open(await planner(createUser), { start: { beside: false } })
  expect(screen.queryByTestId('beside')).toBeNull()
  await step('the user clicks "Paint the fence"', () => click(row(FENCE)))
  await step('it opens beside the list', async () => { await opened('beside', FENCE); expect(rows()).toHaveLength(2) })
  await step('the user presses the down arrow', () => press('ArrowDown'))
  await step('"Fix the gate" is open beside the list', () => opened('beside', GATE))
  await step('the user clicks "Fix the gate" twice', async () => { await click(row(GATE)); await click(row(GATE), 2) })
  await step('it has the whole page', async () => { await opened('full-page', GATE); expect(rows()).toHaveLength(0) })
  await step('the user presses Escape twice', () => press('Escape'))
  await step('it is first beside the list again, and then closed', async () => {
    await opened('beside', GATE)
    await press('Escape')
    expect(screen.queryByTestId('beside')).toBeNull()
    expect(rows()).toHaveLength(2)
  })
})

scenario('The next record opens when the open one leaves', async ({ admin, createUser }, step) => {
  await step('a list of open Jobs with "Paint the fence" open beside it and "Fix the gate" after it', async () => {
    await jobs(admin, [FENCE], [GATE], ['Sweep the yard'])
    await open(await planner(createUser), { where: [['stage', '=', 'Open']] })
    await opened('beside', FENCE)
  })
  await step('"Paint the fence" is done and leaves the list', async () => {
    await click(within(row(FENCE)).getByTestId('cell-stage'))
    await choose('Done')
    await waitFor(() => expect(rows()).toEqual([GATE, 'Sweep the yard']), LONG)
  })
  await step('"Fix the gate" is open beside the list', () => opened('beside', GATE))
})

scenario('A page has the record close when it leaves the list', async ({ admin, createUser }, step) => {
  let page: Partial<TablePieces> = {}
  await step('a page that has a record close once it leaves the list', async () => { page = { where: [['stage', '=', 'Open']], whenGone: 'close' } })
  await step('its list of open Jobs with "Paint the fence" open beside it and "Fix the gate" after it', async () => {
    await jobs(admin, [FENCE], [GATE])
    await open(await planner(createUser), page)
    await opened('beside', FENCE)
  })
  await step('"Paint the fence" is done and leaves the list', async () => {
    await click(within(row(FENCE)).getByTestId('cell-stage'))
    await choose('Done')
    await waitFor(() => expect(rows()).toEqual([GATE]), LONG)
  })
  await step('nothing is open beside the list', () => waitFor(() => expect(screen.queryByTestId('beside')).toBeNull(), LONG))
  await step('the keyboard is back on the list', () => waitFor(() => expect(screen.getByTestId('record-list')).toHaveFocus(), LONG))
})

scenario('A half-written comment is not lost when its Job leaves the list', async ({ admin, createUser }, step) => {
  await step('a list of open Jobs with "Paint the fence" open beside it', async () => {
    await jobs(admin, [FENCE], [GATE])
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: JOBS, property: 'enable_discussion', value: 'true' } })
    await grantRole(admin, { table: 'Comment', role: 'Planner', can_read: true, can_create: true })
    await open(await planner(createUser), { where: [['stage', '=', 'Open']] })
    await opened('beside', FENCE)
  })
  const box = () => commentBox(within(screen.getByTestId('beside')), LONG)
  await step('the user has begun a comment on it', async () => { const input = await box(); await act(async () => { fireEvent.change(input, { target: { value: 'Use the green pa' } }) }) })
  await step('"Paint the fence" is done and leaves the list', async () => {
    await click(within(row(FENCE)).getByTestId('cell-stage'))
    await choose('Done')
    await waitFor(() => expect(rows()).toEqual([GATE]), LONG)
  })
  await step('it is still open, with what the user wrote', async () => {
    await act(() => new Promise((done) => { setTimeout(done, 100) }))
    await opened('beside', FENCE)
    expect(await box()).toHaveValue('Use the green pa')
  })
})

scenario('A link to a Job that the list leaves out', async ({ admin, createUser }, step) => {
  await step('a list of open Jobs, and "Fix the gate" is done', () => jobs(admin, [FENCE], [GATE, 'Done']))
  const at = (open: string): Partial<TablePieces> => ({ where: [['stage', '=', 'Open']], place: { open, full: false, layout: null, group: null }, onMove: () => {} })
  const asha = await planner(createUser)
  await step('the user opens a link to "Fix the gate" on that list', () => open(asha, at('JOB-2')))
  await step('"Fix the gate" is open beside the list', () => opened('beside', GATE))
  await step('a link to a Job that does not exist says it is not here', async () => {
    await open(asha, at('JOB-9'))
    expect(await screen.findByText('This record is not here', {}, LONG)).toBeInTheDocument()
  })
})

scenario('Read a Job beside the list', async ({ admin, createUser }, step) => {
  await step('the Job "Paint the fence" in the stage "Open"', async () => {
    await jobs(admin, [FENCE])
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: JOBS, property: 'enable_discussion', value: 'true' } })
    await grantRole(admin, { table: 'Comment', role: 'Planner', can_read: true, can_create: true })
  })
  await step('the user opens it beside the list', async () => { await open(await planner(createUser)); await opened('beside', FENCE) })
  const right = () => within(screen.getByTestId('beside'))
  await step('the right side shows its number, its title and "Stage" with "Open"', () => {
    expect(right().getByRole('link', { name: 'JOB-1' })).toBeInTheDocument()
    expect(right().getByText('Stage').nextElementSibling).toHaveTextContent('Open')
  })
  await step('below them the user can write a comment', async () => expect(await commentBox(right(), LONG)).toBeInTheDocument())
})

test('a Job read beside the list can be tagged there; Escape closes the list of tags and leaves the Job open', async ({ admin, createUser }) => {
  await jobs(admin, [FENCE])
  await open(await planner(createUser))
  await opened('beside', FENCE)
  const tags = await within(screen.getByTestId('beside')).findByTestId('tags-panel', {}, LONG)
  await addTag(tags, 'urgent')
  await showsTags(tags, 'urgent')
  await act(async () => { fireEvent.keyDown(screen.getByTestId('tag-input'), { key: 'Escape' }) })
  expect(screen.queryByTestId('tag-input')).toBeNull()
  await opened('beside', FENCE)
})

scenario('Read the Jobs as cards', async ({ admin, createUser }, step) => {
  await step('the Jobs "Paint the fence" and "Fix the gate" in a list', () => jobs(admin, [FENCE], [GATE]))
  await open(await planner(createUser), { start: { beside: false } })
  await step('the user chooses cards', () => click(screen.getByTestId('layout-cards')))
  await step('the first Job is open, with every Job as a card beside it', async () => {
    await opened('beside-cards', FENCE)
    expect(within(screen.getByTestId('cards')).getAllByTestId('row')).toHaveLength(2)
    expect(screen.queryByTestId('table')).toBeNull()
  })
  await step('the user clicks the card "Fix the gate"', () => click(row(GATE)))
  await step('"Fix the gate" is open beside the cards', () => opened('beside-cards', GATE))
})

/** Asha has Paint the fence at Open, and changes it to Doing in its row. */
async function changedToDoing(admin: TestClient, createUser: CreateUserFn) {
  await open(await planner(createUser))
  await click(within(row(FENCE)).getByTestId('cell-stage'))
  await choose('Doing')
  await waitFor(() => expect(screen.getByTestId('said')).toHaveTextContent('"Paint the fence" now has Stage: Doing'), LONG)
  expect((await job(admin, 'JOB-1')).stage).toBe('Doing')
}

scenario('Change a stage and undo it', async ({ admin, createUser }, step) => {
  await step('the Job "Paint the fence" in the stage "Open"', () => jobs(admin, [FENCE]))
  await step('the user changes its stage to "Doing" in the row', () => changedToDoing(admin, createUser))
  await step('the Job is in the stage "Doing"', () => expect(within(row(FENCE)).getByTestId('cell-stage')).toHaveTextContent('Doing'))
  await step('the user undoes it', () => click(screen.getByTestId('undo')))
  await step('the Job is in the stage "Open"', async () => {
    await waitFor(async () => expect((await job(admin, 'JOB-1')).stage).toBe('Open'), LONG)
    await waitFor(() => expect(within(row(FENCE)).getByTestId('cell-stage')).toHaveTextContent('Open'), LONG)
  })
})

scenario('Someone else has changed it since', async ({ admin, createUser }, step) => {
  await step('the user changed the stage of "Paint the fence" from "Open" to "Doing" in the row', async () => { await jobs(admin, [FENCE]); await changedToDoing(admin, createUser) })
  await step('someone else has since changed it to "Done"', async () => { await admin.post('/api/save_row', { table: JOBS, row: { ...await job(admin, 'JOB-1'), stage: 'Done' } }) })
  await step('the user undoes their change', () => click(screen.getByTestId('undo')))
  await step('the Job is still in the stage "Done"', async () => {
    await waitFor(() => expect(within(row(FENCE)).getByTestId('cell-stage')).toHaveTextContent('Done'), LONG)
    expect((await job(admin, 'JOB-1')).stage).toBe('Done')
  })
  await step('the user is told it was changed since', () => expect(screen.getByText('"Paint the fence" has been changed since, so it was not undone')).toBeInTheDocument())
})

scenario('A user who may not change a Job can\'t move its card', async ({ admin, createUser }, step) => {
  let reader: TestClient, asha: TestClient
  await step('a user who may read the Jobs but not change them', async () => { await jobs(admin, [FENCE]); reader = await planner(createUser, 'bala', []); asha = await planner(createUser) })
  await step('that user opens the board of Jobs', () => open(reader, { start: { layout: 'board' } }))
  await step('the card "Paint the fence" can\'t be picked up', async () => {
    expect(screen.getByTestId('tile')).toHaveAttribute('draggable', 'false')
    // The same card, for someone who may.
    await open(asha, { start: { layout: 'board' } })
    expect(screen.getByTestId('tile')).toHaveAttribute('draggable', 'true')
  })
})

scenario('The app asks before it saves', async ({ admin, createUser }, step) => {
  function Asks() {
    const [ask, setAsk] = useState<{ save: () => Promise<boolean> } | null>(null)
    return <>
      <Jobs start={{ layout: 'board' }} onDrop={({ value, save }) => (value === 'Done' ? setAsk({ save }) : void save())} />
      {ask && <div role="dialog" aria-label="Is it paid?"><Button onClick={() => { setAsk(null); void ask.save() }}>Yes</Button></div>}
    </>
  }
  await step('a board of Jobs on a page that asks "Is it paid?" before a Job is done', async () => {
    await jobs(admin, [FENCE])
    openPage('planner', await planner(createUser), { page: <Asks /> })
    await screen.findByTestId('board', {}, LONG)
  })
  await step('the user drops "Paint the fence" on "Done"', () => drop(FENCE, 'Done'))
  await step('the Job is still in the stage "Open" while the question stands', async () => {
    expect(screen.getByRole('dialog', { name: 'Is it paid?' })).toBeInTheDocument()
    expect((await job(admin, 'JOB-1')).stage).toBe('Open')
  })
  await step('the user answers yes', () => click(screen.getByRole('button', { name: 'Yes' })))
  await step('the Job is in the stage "Done"', async () => {
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Done' })).getByTestId('tile')).toHaveTextContent(FENCE), LONG)
    expect((await job(admin, 'JOB-1')).stage).toBe('Done')
  })
})

scenario('Find a Job by two words', async ({ admin, createUser }, step) => {
  await step('the Jobs "Paint the fence", "Paint the gate" and "Fix the gate"', () => jobs(admin, [FENCE], ['Paint the gate'], [GATE]))
  await open(await planner(createUser))
  await step('the user searches for "gate paint"', async () => { await press('/'); await act(async () => { fireEvent.change(screen.getByTestId('search-box'), { target: { value: 'gate paint' } }) }) })
  await step('only "Paint the gate" is listed', () => expect(rows()).toEqual(['Paint the gate']))
})

scenario('Pick three Jobs with two clicks', async ({ admin, createUser }, step) => {
  let picked: string[] = []
  await step('a list of four Jobs on a page that acts on picked Jobs', async () => {
    await jobs(admin, ['One'], ['Two'], ['Three'], ['Four'])
    await open(await planner(createUser), { picked: ({ rows }) => { picked = rows.map((r) => r.row_id); return <Button>Archive</Button> } })
  })
  await step('the user picks the first Job, and the third while holding Shift', async () => {
    const boxes = screen.getAllByTestId('pick')
    await click(boxes[0]!)
    await act(async () => { fireEvent.click(boxes[2]!, { shiftKey: true }) })
  })
  await step('three Jobs are picked', () => {
    expect(within(screen.getByTestId('selection-bar')).getByText('3 selected')).toBeInTheDocument()
    expect(picked).toEqual(['JOB-1', 'JOB-2', 'JOB-3'])
  })
})

scenario('Pick and sort the Jobs as cards', async ({ admin, createUser }, step) => {
  let asha: TestClient, picked: string[] = []
  const list: Partial<TablePieces> = { start: { layout: 'cards' }, picked: ({ rows }) => { picked = rows.map((r) => r.row_id); return <Button>Archive</Button> } }
  await step('four Jobs as cards, one of them open, on a page that acts on picked Jobs', async () => {
    await jobs(admin, ['One'], ['Two'], ['Three'], ['Four'])
    asha = await planner(createUser)
    await open(asha, list)
    await opened('beside-cards', 'One')
  })
  await step('the user picks the first card, and the third while holding Shift', async () => {
    const boxes = within(screen.getByTestId('cards')).getAllByRole('checkbox', { name: /^Select (One|Two|Three|Four)$/ })
    await click(boxes[0]!)
    await act(async () => { fireEvent.click(boxes[2]!, { shiftKey: true }) })
  })
  await step('three Jobs are picked, and "One" is still open', async () => {
    expect(within(screen.getByTestId('selection-bar')).getByText('3 selected')).toBeInTheDocument()
    expect(picked).toEqual(['JOB-1', 'JOB-2', 'JOB-3'])
    await opened('beside-cards', 'One')
  })
  await step('the user lets go of them and sorts the cards by "Title"', async () => {
    await click(screen.getByRole('button', { name: 'Clear the selection' }))
    await click(screen.getByRole('button', { name: 'Sort' }))
    await choose('Title')
  })
  await step('the cards are in the order of their titles, also the next time', async () => {
    expect(rows()).toEqual(['Four', 'One', 'Three', 'Two'])
    await waitFor(async () => expect((await asha.get<{ choices: object }>('/api/app_choices/planner')).choices).toHaveProperty('list\\.sort'), LONG)
    await open(asha, list, true)
    await waitFor(() => expect(rows()).toEqual(['Four', 'One', 'Three', 'Two']), LONG)
  })
})

scenario('Asha sees only the Jobs that are done', async ({ admin, createUser }, step) => {
  await step('two Jobs in the stage "Open" and one in "Done"', () => jobs(admin, [FENCE], [GATE], ['Sweep the yard', 'Done']))
  await open(await planner(createUser))
  await step('Asha filters the list by the stage "Done", which says it has 1', async () => {
    await click(screen.getByRole('button', { name: 'Filter' }))
    const done = await screen.findByRole('menuitem', { name: /^Done/ })
    expect(done).toHaveTextContent(/^Done1$/)
    await click(done)
  })
  await step('only that Job is listed, and "Stage: Done" stands above the list', () => {
    expect(rows()).toEqual(['Sweep the yard'])
    expect(screen.getByTestId('filters')).toHaveTextContent('Stage: Done')
  })
  await step('when she takes that away, all three are listed', async () => {
    await click(screen.getByRole('button', { name: 'Remove Stage filter' }))
    expect(rows()).toEqual([FENCE, GATE, 'Sweep the yard'])
    expect(screen.queryByTestId('filters')).toBeNull()
  })
})

scenario('Asha adds an Item while the list is filtered', async ({ admin }, step) => {
  await step('Asha has filtered the list of Items by the shelf "Top"', async () => {
    await installApps(admin, 'pantry')
    for (const [item_name, shelf] of [['Rice', 'Top'], ['Salt', 'Bottom']]) await admin.post('/api/save_row', { table: 'pantry.item', row: { item_name, shelf } })
    openPage('pantry', admin, { page: <ToastProvider><RecordList table="pantry.item" /></ToastProvider> })
    await screen.findByTestId('record-list', {}, LONG)
    await click(screen.getByRole('button', { name: 'Filter' }))
    // Supplier is offered too, so the list asks by what first.
    if (!screen.queryByRole('menuitem', { name: /^Top/ })) await choose('Shelf')
    await click(await screen.findByRole('menuitem', { name: /^Top/ }))
    expect(rows()).toEqual(['Rice'])
  })
  await step('she adds the Item "Tamarind" at the top of the list', () => userEvent.type(screen.getByRole('combobox', { name: 'Add Item' }), 'Tamarind{Enter}'))
  await step('the filter is gone, and "Tamarind" is listed', async () => {
    await waitFor(() => expect(rows()).toContain('Tamarind'), LONG)
    expect(screen.queryByTestId('filters')).toBeNull()
    expect(rows()).toHaveLength(3)
  })
})

scenario('Asha finds the Job she added last', async ({ admin, createUser }, step) => {
  let asha: TestClient
  await step('Jobs added in the order "One", "Two" and "Three", in a list that shows no date', async () => {
    await jobs(admin, ['One'], ['Two'], ['Three'])
    // One test's rows share a moment.
    for (const [i, id] of ['JOB-1', 'JOB-2', 'JOB-3'].entries()) await sql`update ${sql(await tableRelation('planner.job'))} set created_at = now() - ${`${10 - i} minutes`}::interval where row_id = ${id}`
    asha = await planner(createUser)
    await open(asha)
  })
  await step('Asha sorts the list by "Created"', async () => { await click(screen.getByRole('button', { name: 'Sort' })); await choose('Created') })
  await step('"Three" is first, and the list is sorted the same the next time', async () => {
    expect(rows()).toEqual(['Three', 'Two', 'One'])
    await waitFor(async () => expect((await asha.get<{ choices: object }>('/api/app_choices/planner')).choices).toHaveProperty('list\\.sort'), LONG)
    await open(asha, {}, true)
    await waitFor(() => expect(rows()).toEqual(['Three', 'Two', 'One']), LONG)
  })
})

scenario('Asha adds an item and sees where it landed', async ({ admin }, step) => {
  const box = () => screen.getByRole('combobox', { name: 'Add Item' })
  await step('a list of Items that a page only names the Table of', async () => {
    await installApps(admin, 'pantry')
    await admin.post('/api/save_row', { table: 'pantry.item', row: { item_name: 'Rice' } })
    openPage('pantry', admin, { page: <ToastProvider><RecordList table="pantry.item" /></ToastProvider> })
    await screen.findByTestId('record-list', {}, LONG)
  })
  await step('Asha types "Tamarind" in the box at its top', () => userEvent.type(box(), 'Tamarind'))
  await step('a line under it says that Enter adds the Item "Tamarind", and the next that it can search instead', () =>
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Add Item “Tamarind”Enter', 'Search for “Tamarind”', 'Add With More Details']))
  await step('she presses Enter', () => userEvent.keyboard('{Enter}'))
  await step('"Tamarind" is in the list, marked as just added, and open beside it', async () => {
    await waitFor(() => expect(document.querySelector('tr[data-added]')).toHaveTextContent('Tamarind'), LONG)
    await opened('beside', 'Tamarind')
    expect(box()).toHaveFocus()
  })
})

scenario('Two items one after another', async ({ admin }, step) => {
  const add = (name: string) => onScreen().fillIn('Add Item', name).pressKey('Enter')
  const standsOut = (name: string) => waitFor(() => expect([...document.querySelectorAll('tr[data-added]')].map((row) => within(row as HTMLElement).getAllByRole('link')[0]!.textContent)).toEqual([name]), LONG)
  await step('Asha has added "Tamarind" from the top of a list of Items', async () => {
    await installApps(admin, 'pantry')
    openPage('pantry', admin, { page: <ToastProvider><RecordList table="pantry.item" /></ToastProvider> })
    await add('Tamarind')
    await standsOut('Tamarind')
  })
  await step('she goes on to type and add "Jaggery"', () => add('Jaggery'))
  await step(/^"Jaggery" stands out and is open/, async () => { await standsOut('Jaggery'); await opened('beside', 'Jaggery') })
})

scenario('Asha adds an item with its shelf', async ({ admin }, step) => {
  await step('Asha has typed "Tamarind" in the box at the top of a list of Items', async () => {
    await installApps(admin, 'pantry')
    openPage('pantry', admin, { page: <ToastProvider><RecordList table="pantry.item" /></ToastProvider> })
    await screen.findByTestId('record-list', {}, LONG)
    await userEvent.type(screen.getByRole('combobox', { name: 'Add Item' }), 'Tamarind')
  })
  await step('she opens more details, chooses the shelf "Top" and adds it', async () => {
    await click(screen.getByRole('option', { name: 'Add With More Details' }))
    await userEvent.selectOptions(await within(await screen.findByRole('group', { name: 'More about this item' })).findByLabelText('Shelf', {}, LONG), 'Top')
    await click(screen.getByRole('button', { name: 'Add Item' }))
    await waitFor(() => expect(screen.queryByRole('group', { name: 'More about this item' })).toBeNull(), LONG)
  })
  await step('the Item "Tamarind" is on the shelf "Top"', () => waitFor(async () =>
    expect((await admin.get<{ data: object[] }>(`/api/table/pantry.item?fields=${encodeURIComponent('["item_name","shelf"]')}`)).data).toMatchObject([{ item_name: 'Tamarind', shelf: 'Top' }]), LONG))
})

scenario('Rows that open nothing', async ({ admin, createUser }, step) => {
  const real = globalThis.fetch, asked: string[] = []
  await step('a page that lists the Jobs "Paint the fence" and "Fix the gate" to a user who may not read Jobs', async () => {
    await jobs(admin, [FENCE], [GATE])
    const guest = await planner(createUser, 'chitra', [])
    globalThis.fetch = ((input, init) => { asked.push(decodeURIComponent(String(input))); return real(input, init) }) as typeof fetch
    openPage('planner', guest, { page: <ToastProvider><RecordList name="shown" record={false} label="Jobs" rows={[FENCE, GATE].map((title, i) => ({ row_id: `JOB-${i + 1}`, title }))} nameOf={(job) => job.title}
      columns={[{ name: 'title', label: 'Title', sort: (job) => job.title, cell: (job) => job.title }]} card={(job) => job.title} empty={{ title: 'No Jobs', body: 'None.' }} /></ToastProvider> })
    await screen.findByTestId('record-list', {}, LONG)
  })
  const shown = () => screen.getAllByTestId('row').map((row) => row.textContent)
  try {
    await step('the user clicks "Fix the gate"', () => click(screen.getAllByTestId('row')[1]!))
    await step('nothing opens beside the list or in its place', () => {
      expect(screen.queryByTestId('beside')).toBeNull()
      expect(screen.queryByTestId('full-page')).toBeNull()
      expect(shown()).toEqual([FENCE, GATE])
    })
    await step('the user sorts the list by "Title"', () => click(screen.getByTestId('sort-title')))
    await step('"Fix the gate" is first', () => expect(shown()).toEqual([GATE, FENCE]))
    await step('the server was asked nothing about Jobs', async () => {
      await waitFor(() => expect(asked.some((path) => path.startsWith('/api/app_choices/planner'))).toBe(true), LONG)
      expect(asked.filter((path) => path.includes(JOBS))).toEqual([])
    })
  } finally { globalThis.fetch = real }
})

scenario('The site\'s default reaches whoever has not chosen', async ({ admin, createUser }, step) => {
  const list: Partial<TablePieces> = { name: 'jobs', start: { group: 'stage' } }
  let asha: TestClient, bala: TestClient
  await step('a page of Jobs whose app starts it as a table grouped by "Stage"', async () => {
    await jobs(admin, [FENCE], [GATE])
    asha = await planner(createUser)
    bala = await planner(createUser, 'bala')
    await open(bala, list)
    expect(layoutNow()).toBe('table')
    expect(screen.getByTestId('group')).toHaveAttribute('aria-label', 'Open')
  })
  await step('Asha chose the board there, and Bala chose nothing', async () => {
    await open(asha, list)
    await click(screen.getByTestId('layout-board'))
    await waitFor(async () => expect((await asha.get<{ choices: object }>('/api/app_choices/planner')).choices).toHaveProperty('list\\.layout'), LONG)
  })
  await step('a System Manager makes cards the site\'s default for that page', () => admin.put(`/api/table_view_default/${JOBS}`, { page: 'planner:jobs', settings: { layout: 'cards' } }))
  await step('the page opens as a board for Asha', async () => { await open(asha, list, true); await waitFor(() => expect(layoutNow()).toBe('board'), LONG) })
  await step('it opens as cards for Bala, still grouped by "Stage"', async () => {
    await open(bala, list, true)
    await waitFor(() => expect(layoutNow()).toBe('cards'), LONG)
    expect(screen.getByTestId('group')).toHaveAttribute('aria-label', 'Open')
  })
  await step('Asha goes back to the default', async () => { await open(asha, list, true); await click(await screen.findByTestId('to-default', {}, LONG)) })
  await step('the page opens as cards for her too', async () => {
    expect(layoutNow()).toBe('cards')
    await waitFor(async () => expect((await asha.get<{ choices: object }>('/api/app_choices/planner')).choices).not.toHaveProperty('list\\.layout'), LONG)
    await open(asha, list, true)
    await waitFor(() => expect(layoutNow()).toBe('cards'), LONG)
  })
})

/** Holds back what the server says of how pages open, until the gate is opened; `given` counts the answers. */
function slowOpening(slow: ReturnType<typeof gate>) {
  const real = globalThis.fetch, held = { given: 0, end: () => { globalThis.fetch = real } }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!/^\/api\/(app_choices\/|table_view_default\/.*\?page=)/.test(String(input)) || (init?.method ?? 'GET') !== 'GET') return real(input, init)
    await slow.opened
    try { return await real(input, init) } finally { held.given++ }
  }) as typeof fetch
  return held
}

scenario('An answer that comes late does not change the list under the user', async ({ admin, createUser }, step) => {
  const slow = gate()
  let asha: TestClient, held: ReturnType<typeof slowOpening>
  await step('cards are the site\'s default for a page of Jobs', async () => {
    await jobs(admin, [FENCE], [GATE])
    await admin.put(`/api/table_view_default/${JOBS}`, { page: 'planner:planner.job', settings: { layout: 'cards' } })
    asha = await planner(createUser)
  })
  await step('the user opens the page in a browser that has not seen it, and the server is slow', async () => { held = slowOpening(slow); await open(asha, {}, true) })
  await step('the list is there at once, as a table', () => { expect(rows()).toEqual([FENCE, GATE]); expect(layoutNow()).toBe('table') })
  await step('the user clicks the second Job', () => click(row(GATE)))
  await step('it is still a table with that Job open once the answers have come', async () => {
    slow.open()
    await waitFor(() => expect(held.given).toBeGreaterThan(1), LONG)
    await act(() => new Promise((done) => { setTimeout(done, 50) }))
    expect(layoutNow()).toBe('table')
    await opened('beside', GATE)
  })
  await step('the page opens as cards the next time, before the server has answered', async () => {
    held.end()
    const again = slowOpening(gate())
    try { await open(asha); expect(layoutNow()).toBe('cards') } finally { again.end() }
  })
})

scenario('A slow Table default does not hold the list back', async ({ admin, createUser }, step) => {
  const slow = gate(), real = globalThis.fetch
  let asked = false, asha: TestClient
  await step('the default view of Jobs also shows "Starts on"', async () => {
    await jobs(admin, [FENCE])
    await admin.put(`/api/table_view_default/${JOBS}`, { settings: { shownCols: ['title', 'stage', 'starts_on'] } })
    asha = await planner(createUser)
  })
  await step('the user opens the list for the first time, and that default is slow', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (/^\/api\/table_view_default\/[^?]*$/.test(String(input))) { asked = true; await slow.opened }
      return real(input, init)
    }) as typeof fetch
    await open(asha, { name: undefined }, true)
  })
  await step('the list is there with its Job', () => { expect(asked).toBe(true); expect(rows()).toEqual([FENCE]); expect(screen.queryByRole('columnheader', { name: 'Starts on' })).toBeNull() })
  await step('it shows "Starts on" once the default has come, and never went away meanwhile', async () => {
    const list = screen.getByTestId('record-list')
    slow.open()
    expect(await screen.findByRole('columnheader', { name: 'Starts on' }, LONG)).toBeInTheDocument()
    expect(screen.getByTestId('record-list')).toBe(list)
    globalThis.fetch = real
  })
})

scenario('A link shows its own layout and changes nobody\'s choice', async ({ admin, createUser }, step) => {
  let asha: TestClient
  const at = (layout: 'board' | null) => ({ place: { open: null, full: false, layout, group: null }, onMove: () => {} })
  await step('Asha left the page of Jobs as a table', async () => {
    await jobs(admin, [FENCE])
    asha = await planner(createUser)
    await open(asha, { start: { layout: 'cards' } })
    await click(screen.getByTestId('layout-table'))
    await waitFor(async () => expect(JSON.stringify((await asha.get<{ choices: object }>('/api/app_choices/planner')).choices)).toContain('table'), LONG)
  })
  await step('she opens a link to it as a board', () => open(asha, { start: { layout: 'cards' }, ...at('board') }))
  await step('it shows the board', () => expect(screen.getByTestId('board')).toBeInTheDocument())
  await step('without the link the page still opens as a table for her', async () => {
    cleanup()
    await open(asha, { start: { layout: 'cards' }, ...at(null) }, true)
    await waitFor(() => expect(layoutNow()).toBe('table'), LONG)
  })
})

scenario('Act on picked Jobs where there is little room', async ({ admin, createUser }, step) => {
  // jsdom lays nothing out: every action is 80 wide, and `room` is what the line leaves them.
  let room = 170
  const wide = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => 80)
  const inside = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.dataset.testid === 'picked-actions' ? room : 0 })
  function Acts() {
    const [places, setPlaces] = useState(false)
    return <><button>Finish</button><button onClick={() => setPlaces(true)}>Move To</button><button>Delete</button>{places && <ul aria-label="Places" />}</>
  }
  const line = () => screen.getByTestId('selection-bar'), inLine = () => within(line()).getAllByRole('button').filter((button) => !button.closest('[data-over]')).map((button) => button.textContent || button.getAttribute('aria-label'))
  await step('a list of Jobs on a page that can "Finish", "Move To" and "Delete" picked Jobs, with room for "Finish"', async () => {
    await jobs(admin, [FENCE], [GATE])
    await open(await planner(createUser), { picked: () => <Acts /> })
  })
  await step('the user picks a Job', () => click(within(row(FENCE)).getByTestId('pick')))
  await step('the line shows "1 selected", "Finish" and "More"', () => {
    expect(line()).toHaveTextContent('1 selected')
    expect(inLine()).toEqual(['Finish', 'More', 'Clear the selection'])
  })
  await step('the user opens "More" with the keyboard', async () => {
    const more = within(line()).getByRole('button', { name: 'More' })
    more.focus()
    await click(more, 0)
  })
  await step('it offers "Move To" and "Delete"', () => {
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Move To', 'Delete'])
    expect(screen.getByRole('menuitem', { name: 'Move To' })).toHaveFocus()
  })
  await step('the user chooses "Move To"', () => choose('Move To'))
  await step('the page\'s own list of places opens', () => { expect(screen.getByRole('list', { name: 'Places' })).toBeInTheDocument(); expect(screen.queryByRole('menuitem')).toBeNull() })
  await step('there is room for all three', async () => { room = 400; await click(within(row(GATE)).getByTestId('pick')) })
  await step('the line shows them, without "More"', () => { expect(inLine()).toEqual(['Finish', 'Move To', 'Delete', 'Clear the selection']); wide.mockRestore(); inside.mockRestore() })
})
