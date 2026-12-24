// app-navigation (#1744): opening a record keeps the person in the app, on Repairs' own page with the platform's bar
// over it, against the in-process server.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, vi } from 'vitest'
import { openRecordIn, rowHref, withOpenRecord } from 'shared'
import { sql } from 'server/src/db'
import { scenarioFor } from 'server/test/scenario'
import { REPAIRS } from 'server/test/made-up-app'
import { ADMINISTRATOR, TEAM, Repairs } from 'server/test/repairs-world'
import { grantRole, makeTable } from 'server/test/fixtures'
import { test as base } from '../pg-test'
import { forgetOpens } from '@featherbase/ui-kit'
import { openRepair, openRepairs, repairOpens } from '../repairs-page'
import { barOver, closeBar, left, noRecordOpen, onTheWholePage, paneRoot, recordOpen } from '../app-with-bar'

const test = base.extend(REPAIRS.pinning)
const scenario = scenarioFor(test, 'app-navigation')
const APP = { name: 'repairs', title: 'Repairs' }

afterEach(() => { closeBar(); vi.restoreAllMocks(); forgetOpens(); window.history.replaceState(null, '', '/') })

/** The reporter's name as the open repair draws it. */
const reporter = (r: Repairs) => document.querySelector<HTMLElement>(`#root [data-table="Person"][data-row="${r.ids.Anjali}"]`)
const link = (r: Repairs) => waitFor(() => { expect(reporter(r)).toHaveAttribute('data-record-link', 'link'); return reporter(r)! })
async function open(r: Repairs, actor: string, address = `?repair=${r.repair.row_id}`) {
  await openRepairs(r.people[actor]!, address)
  barOver(APP, r.people[actor]!)
  await repairOpens(r.repair.row_id)
}
async function openHerRecord(r: Repairs) {
  await open(r, ADMINISTRATOR)
  fireEvent.click(await link(r))
  return recordOpen('Anjali')
}
/** Repairs is still the page, showing the repair. */
function stillInRepairs() {
  expect(window.location.pathname).toBe('/repairs/')
  expect(left).toEqual([])
  expect(openRepair()).toBeInTheDocument()
}
const back = () => act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)) })

scenario('Open a person from a repair', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step('Anjali has reported a repair, and a System Manager is reading it in Repairs', async () => { await r.report(); await open(r, ADMINISTRATOR) })
  const before = window.location.search
  await step("the System Manager opens Anjali's name", async () => { fireEvent.click(await link(r)) })
  await step("Anjali's record is shown", async () => {
    const record = await recordOpen('Anjali')
    expect(await record.findByText('anjali@people.example.test')).toBeInTheDocument()
  })
  await step('the System Manager is still in Repairs, with the repair as it was', () => {
    stillInRepairs()
    expect(window.location.search.startsWith(before)).toBe(true)
  })
}, 60_000)

scenario('Close the record', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step("a System Manager has opened Anjali's record from her repair in Repairs", async () => { await r.report(); record = await openHerRecord(r) })
  await step('they close the record', () => userEvent.click(record.getByRole('button', { name: 'Close' })))
  await step('only the repair is shown', async () => { await noRecordOpen(); stillInRepairs(); expect(openRecordIn(window.location.search)).toBeNull() })
  await step("the keyboard is back on Anjali's name", () => waitFor(() => expect(document.activeElement).toBe(reporter(r))))
}, 60_000)

scenario("Someone who can't use the Admin opens a person from a repair", async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step("Anjali has reported a repair, everyone may read people, and Anjali can't use the Admin", async () => {
    await r.report()
    await grantRole(admin, { role: 'All', table: 'Person', can_read: true })
    expect(await r.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step('Anjali opens her own name from the repair in Repairs', async () => { await open(r, 'Anjali'); fireEvent.click(await link(r)) })
  await step('her record is shown, still in Repairs', async () => {
    const record = await recordOpen('Anjali')
    expect(await record.findByText('anjali@people.example.test')).toBeInTheDocument()
    stillInRepairs()
  })
  await step('nothing there leads to the Admin', () => {
    expect(paneRoot().queryByText('Open In The Admin')).toBeNull()
    expect(paneRoot().queryAllByRole('link').filter((a) => a.getAttribute('href')!.includes('/admin/'))).toEqual([])
  })
}, 60_000)

scenario('Someone who may not read people sees a name as plain text', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step('Anjali has reported a repair, and may not read people', async () => {
    await r.report()
    const me = await r.people.Anjali!.get<{ capabilities: { tables: string[] } }>('/api/whoami')
    expect(me.capabilities.tables).not.toContain('Person')
  })
  await step('Anjali opens the repair in Repairs', () => open(r, 'Anjali'))
  await step("the reporter's name is plain text", async () => {
    await waitFor(() => expect(reporter(r)).toBeInTheDocument())
    // Long enough for the question about what Anjali may read to have been answered.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(reporter(r)).toHaveAttribute('data-record-link', 'text')
  })
}, 60_000)

scenario('A link from a colleague to a record the person may not read', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step('Anjali may not read people', () => r.report())
  await step("Anjali follows a colleague's link to a person's record in Repairs", () =>
    open(r, 'Anjali', withOpenRecord(`?repair=${r.repair.row_id}`, { table: 'Person', row: r.ids.Bala! })))
  await step("she is told she can't see the record, and not whose it is", async () => {
    const record = await recordOpen('Not Available')
    expect(record.getByText("You can't see this record, or it is no longer there.")).toBeInTheDocument()
    expect(document.querySelector('featherbase-record')!.shadowRoot!.querySelector('aside')).not.toHaveTextContent(/Bala|psn_/)
  })
}, 60_000)

scenario("From one person's record to another and back", async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step("Anjali's record says Bala's replaced it, and a System Manager has opened it from her repair in Repairs", async () => {
    await r.report()
    await sql`update person set replaced_by = ${r.ids.Bala!}, enabled = false where row_id = ${r.ids.Anjali!}`
    record = await openHerRecord(r)
  })
  await step("they open Bala's record from Anjali's", async () => { fireEvent.click(await record.findByRole('link', { name: /^Bala/ })) })
  await step("Bala's record is shown, still in Repairs", async () => { record = await recordOpen('Bala'); stillInRepairs() })
  await step('they go back', async () => { await userEvent.click(await record.findByRole('button', { name: 'Anjali' })) })
  await step("Anjali's record is shown", async () => { await recordOpen('Anjali'); stillInRepairs() })
  await step('they go back with the browser', back)
  await step('only the repair is shown', async () => { await noRecordOpen(); stillInRepairs() })
}, 60_000)

scenario('Read a person on the whole page', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step("a System Manager has opened Anjali's record from her repair in Repairs", async () => { await r.report(); record = await openHerRecord(r) })
  const repair = openRepair()
  await step('they give the record the whole page', async () => { await userEvent.click(await record.findByRole('button', { name: 'Full Page' })) })
  await step("Anjali's record has the page, still in Repairs", async () => {
    await waitFor(() => expect(onTheWholePage()).toBe(true))
    record = await recordOpen('Anjali')
    stillInRepairs()
  })
  await step('they go back', () => userEvent.click(record.getByRole('button', { name: 'Back To Repairs' })))
  await step('the repair is shown as it was', async () => {
    await noRecordOpen()
    expect(onTheWholePage()).toBe(false)
    stillInRepairs()
    expect(openRepair()).toBe(repair)
  })
}, 60_000)

scenario('Load the page again', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step("a System Manager has opened Anjali's record from her repair in Repairs", async () => { await r.report(); await openHerRecord(r) })
  await step('they load the page again', async () => {
    const at = window.location.search
    closeBar()
    await open(r, ADMINISTRATOR, at)
  })
  await step("Anjali's record is still open beside her repair", async () => { await recordOpen('Anjali'); stillInRepairs() })
}, 60_000)

/** A made-up Table of stores, which no app has a page for. */
async function stores(r: Repairs, admin: Repairs['admin'], role: string, write: boolean) {
  await r.setup()
  await makeTable(admin, { name: 'Store', id_pattern: 'prompt', title_column: 'store_name', columns: ['store_name', 'phone'] })
  await grantRole(admin, { table: 'Store', role, can_read: true, can_write: write })
  await admin.post('/api/save_row', { table: 'Store', row: { row_id: 'LKS', store_name: 'Lakeside', phone: '214' } })
}
const phone = async (admin: Repairs['admin']) => (await admin.get<{ phone: string }>('/api/table/Store/LKS')).phone
async function openLakeside(r: Repairs, actor: string) {
  await openRepairs(r.people[actor]!, withOpenRecord('', { table: 'Store', row: 'LKS' }))
  barOver(APP, r.people[actor]!)
  const record = await recordOpen(/^Lakeside/)
  await record.findByText('214')
  return record
}

scenario("Correct a store's phone number", async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step('the store "Lakeside" is open in an app, and the user may change stores', async () => {
    await stores(r, admin, TEAM, true)
    record = await openLakeside(r, 'Farida')
  })
  await step('they correct its phone number and save', async () => {
    await userEvent.click(await record.findByRole('button', { name: 'Edit' }))
    const box = await record.findByRole('textbox', { name: /phone/i })
    fireEvent.change(box, { target: { value: '220' } })
    // Leaving with it unsaved asks first.
    await userEvent.click(record.getByRole('button', { name: 'Close' }))
    await userEvent.click(await paneRoot().findByRole('button', { name: 'Stay' }))
    expect(box).toHaveValue('220')
    await userEvent.click(record.getByRole('button', { name: 'Save' }))
  })
  await step('the store has the new number', async () => {
    await waitFor(async () => expect(await phone(admin)).toBe('220'))
    expect(await record.findByText('220')).toBeInTheDocument()
  })
}, 60_000)

scenario('Someone who may only read the store', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step('the store "Lakeside" is open in an app, and the user may only read stores', async () => {
    await stores(r, admin, 'All', false)
    record = await openLakeside(r, 'Anjali')
  })
  await step('they look for a way to change it', () => new Promise((resolve) => setTimeout(resolve, 500)))
  await step('there is none', () => {
    expect(record.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(record.queryAllByRole('textbox')).toEqual([])
  })
}, 60_000)

scenario('Open a record from the search', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  let page!: ReturnType<typeof barOver>
  await step('a System Manager is in Repairs', async () => {
    await stores(r, admin, 'All', false)
    await openRepairs(admin)
    page = barOver(APP, admin)
  })
  await step('they search for "Lakeside" and choose the store', async () => {
    fireEvent.click(await page.sidebar.findByTestId('command-field'))
    fireEvent.change(await page.bar.findByLabelText('Search or type a command'), { target: { value: 'Lakeside' } })
    fireEvent.click(await page.bar.findByTestId('awesomebar-doc', {}, { timeout: 15_000 }))
  })
  await step("the store's record is shown, still in Repairs", async () => {
    await recordOpen(/^Lakeside/)
    expect(window.location.pathname).toBe('/repairs/')
    expect(left).toEqual([])
  })
}, 60_000)

test("opening a person from a repair's Share box puts the box away", async ({ admin, createUser }) => {
  const r = new Repairs(admin, createUser)
  await r.report()
  await open(r, ADMINISTRATOR)
  fireEvent.click(await screen.findByTestId('share-button'))
  fireEvent.click(await within(await screen.findByTestId('share-panel')).findByRole('link', { name: /^Anjali/ }))
  await recordOpen('Anjali')
  expect(screen.queryByTestId('share-panel')).toBeNull()
}, 60_000)

test('a record opened in the app is offered in the Admin only to someone who can use it', async ({ admin, createUser }) => {
  const r = new Repairs(admin, createUser)
  await r.report()
  const record = await openHerRecord(r)
  expect(await record.findByRole('link', { name: 'Open In The Admin' })).toHaveAttribute('href', rowHref('Person', r.ids.Anjali!))
}, 60_000)
