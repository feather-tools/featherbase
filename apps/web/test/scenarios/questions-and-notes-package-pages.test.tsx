// questions-and-notes (#1654): where the record opens for someone who can't use the Admin, as a starred one does (#1683).
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import { QUESTIONS_AND_NOTES_PATH } from 'shared'
import { grantRole, makeTable } from 'server/test/fixtures'
import { say } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { pinning, Tickets } from 'server/test/tickets-world'
import { test as base, renderApp } from '../pg-test'

configure({ asyncUtilTimeout: 10_000 })
const test = base.extend(pinning)
const scenario = scenarioFor(test, 'questions-and-notes')
const ALARM = 'Freezer alarm'
const CALL = 'Call the electrician'

scenario("Someone without the Admin finds a note they made on a ticket", async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step("the user can't use the Admin", async () => {
    await t.setup()
    expect(await t.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step(/has a note on the ticket/, async () => {
    await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
    await makeTable(admin, { name: 'Note Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'], enable_discussion: true })
    await admin.post('/api/save_row', { table: 'Note Errand', row: { row_id: 'E-1', title: CALL } })
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'tickets.ticket', property: 'enable_discussion', value: 'true' } })
    await grantRole(admin, { table: 'Note Errand', role: 'All', can_read: true })
    await grantRole(admin, { table: 'Comment', role: 'All', can_read: true, can_create: true })
    await say(t.people.Anjali!, { table: 'tickets.ticket', row_id: t.ticket.row_id }, 'It rang twice', { kind: 'Note' })
    await say(t.people.Anjali!, { table: 'Note Errand', row_id: 'E-1' }, 'Ask for a quote', { kind: 'Note' })
  })
  const page = () => within(screen.getByTestId('questions-and-notes-page'))
  await step('the user opens their notes', async () => {
    await renderApp(QUESTIONS_AND_NOTES_PATH, t.people.Anjali!)
    fireEvent.click(await screen.findByRole('tab', { name: 'My Notes 2' }))
  })
  await step('"Freezer alarm" leads to its page in Tickets', async () =>
    expect(await page().findByRole('link', { name: ALARM })).toHaveAttribute('href', `/tickets/?ticket=${t.ticket.row_id}`))
  await step(/is plain text/, async () => {
    expect(await page().findByText(CALL)).toBeInTheDocument()
    expect(page().queryByRole('link', { name: CALL })).toBeNull()
  })
})

scenario('A System Manager finds a note they made on a ticket', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step(/has a note on the ticket/, async () => {
    await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'tickets.ticket', property: 'enable_discussion', value: 'true' } })
    await say(admin, { table: 'tickets.ticket', row_id: t.ticket.row_id }, 'It rang twice', { kind: 'Note' })
  })
  await step('they open their notes', async () => {
    await renderApp(QUESTIONS_AND_NOTES_PATH, admin)
    fireEvent.click(await screen.findByRole('tab', { name: 'My Notes 1' }))
  })
  await step('"Freezer alarm" leads to its page in Tickets', async () => {
    const link = await within(screen.getByTestId('questions-and-notes-page')).findByRole('link', { name: ALARM })
    await waitFor(() => expect(link).toHaveAttribute('href', `/tickets/?ticket=${t.ticket.row_id}`))
  })
})
