// questions-and-notes (#1654): where the record opens for someone who can't use the Admin, as a starred one does (#1683).
import { configure, fireEvent, screen, within } from '@testing-library/react'
import { expect } from 'vitest'
import { QUESTIONS_AND_NOTES_PATH } from 'shared'
import { grantRole, makeTable } from 'server/test/fixtures'
import { say } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { REPAIRS } from 'server/test/made-up-app'
import { Repairs } from 'server/test/repairs-world'
import { test as base, renderApp } from '../pg-test'

configure({ asyncUtilTimeout: 10_000 })
const test = base.extend(REPAIRS.pinning)
const scenario = scenarioFor(test, 'questions-and-notes')
const ALARM = 'Freezer alarm'
const CALL = 'Call the electrician'

scenario("Someone without the Admin finds a note they made on a repair", async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step("the user can't use the Admin", async () => {
    await r.setup()
    expect(await r.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step(/has a note on the repair/, async () => {
    await r.report(ALARM)
    await makeTable(admin, { name: 'Note Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'], enable_discussion: true })
    await admin.post('/api/save_row', { table: 'Note Errand', row: { row_id: 'E-1', title: CALL } })
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'repairs.repair', property: 'enable_discussion', value: 'true' } })
    await grantRole(admin, { table: 'Note Errand', role: 'All', can_read: true })
    await grantRole(admin, { table: 'Comment', role: 'All', can_read: true, can_create: true })
    await say(r.people.Anjali!, { table: 'repairs.repair', row_id: r.repair.row_id }, 'It rang twice', { kind: 'Note' })
    await say(r.people.Anjali!, { table: 'Note Errand', row_id: 'E-1' }, 'Ask for a quote', { kind: 'Note' })
  })
  const page = () => within(screen.getByTestId('questions-and-notes-page'))
  await step('the user opens their notes', async () => {
    await renderApp(QUESTIONS_AND_NOTES_PATH, r.people.Anjali!)
    fireEvent.click(await screen.findByRole('tab', { name: 'My Notes 2' }))
  })
  await step('"Freezer alarm" leads to its page in Repairs', async () =>
    expect(await page().findByRole('link', { name: ALARM })).toHaveAttribute('href', `/repairs/?repair=${r.repair.row_id}`))
  await step(/is plain text/, async () => {
    expect(await page().findByText(CALL)).toBeInTheDocument()
    expect(page().queryByRole('link', { name: CALL })).toBeNull()
  })
})
