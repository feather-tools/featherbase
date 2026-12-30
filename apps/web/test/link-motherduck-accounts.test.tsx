// #1396: MotherDuck Accounts › Link to people, as a System Manager works through it:
// accounts still to link, each with the people its username reads as; one click links,
// Undo takes it back, and Close their tickets now queues the sync.
import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { sql } from 'server/src/db'
import { makePerson } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, onScreen, renderApp } from './pg-test'

configure({ asyncUtilTimeout: 10_000 })

const PAGE = '/featherbase/admin/link-motherduck-accounts'

async function accounts() {
  const priya = await makePerson({ full_name: 'Priya Raman' })
  const priyanka = await makePerson({ full_name: 'Priyanka S' })
  const done = await makePerson({ full_name: 'Done Person' })
  await sql`insert into motherduck_account (row_id, username, full_name, email, account_status, service_account, review_ticket, person) values
    ('md-priya', 'priya', 'Priya R', 'priya@elsewhere.example', 'Active', false, 'FT-1396A', null),
    ('md-zed', 'zed_nobody', null, 'zed@elsewhere.example', 'Deprovisioned', false, 'FT-1396B', null),
    ('md-done', 'done_one', null, null, 'Active', false, null, ${done}),
    ('md-bot', 'loader_bot', null, null, 'Active', true, null, null)`
  return { priya, priyanka, done }
}

test('lists the accounts to link with their suggestions; the filters count and switch', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  const page = await screen.findByTestId('link-motherduck-accounts')
  expect(within(page).getByRole('heading', { level: 1 })).toHaveTextContent('Link MotherDuck Accounts to People')
  const filters = within(page).getByTestId('md-filters')
  expect(await within(filters).findByRole('button', { name: /To link · 2/ })).toHaveAttribute('aria-pressed', 'true')
  expect(within(filters).getByRole('button', { name: /Linked · 1/ })).toBeInTheDocument()
  expect(within(filters).getByRole('button', { name: /Service accounts · 1/ })).toBeInTheDocument()

  const rows = await within(page).findAllByTestId('md-account')
  expect(rows.map((r) => r.getAttribute('data-username'))).toEqual(['priya', 'zed_nobody'])
  expect(rows[0]).toHaveTextContent('Priya R')
  expect(rows[0]).toHaveTextContent('priya@elsewhere.example')
  expect(rows[0]).toHaveTextContent('Active')
  expect(rows[0]).toHaveTextContent('FT-1396A')
  const picks = within(rows[0]).getAllByTestId('md-suggestion')
  expect(picks.map((p) => p.textContent)).toEqual([expect.stringContaining('Priya Raman'), expect.stringContaining('Priyanka S')])
  expect(rows[1]).toHaveTextContent('No suggestions: no one’s name starts like this username')

  await userEvent.click(within(filters).getByRole('button', { name: /Linked · 1/ }))
  const linked = await within(page).findAllByTestId('md-account')
  expect(linked.map((r) => r.getAttribute('data-username'))).toEqual(['done_one'])
  expect(linked[0]).toHaveTextContent('Done Person')
  await userEvent.click(within(filters).getByRole('button', { name: /Service accounts · 1/ }))
  await waitFor(() => expect(within(page).getAllByTestId('md-account').map((r) => r.getAttribute('data-username'))).toEqual(['loader_bot']))
})

test('a suggestion links at once; Undo takes it back', async ({ admin }) => {
  const { priya } = await accounts()
  await renderApp(PAGE, admin)
  const page = await screen.findByTestId('link-motherduck-accounts')
  const row = (await within(page).findAllByTestId('md-account'))[0]
  await userEvent.click(within(row).getAllByTestId('md-suggestion')[0])
  await waitFor(async () => expect((await sql`select person from motherduck_account where row_id = 'md-priya'`)[0].person).toBe(priya))
  const done = await within(page).findByTestId('md-linked-now')
  expect(done).toHaveTextContent('priya')
  expect(done).toHaveTextContent('Priya Raman')
  expect(within(page).getByRole('button', { name: /To link · 1/ })).toBeInTheDocument()

  await userEvent.click(within(done).getByRole('button', { name: 'Undo' }))
  await waitFor(async () => expect((await sql`select person from motherduck_account where row_id = 'md-priya'`)[0].person).toBeNull())
  expect(await within(page).findByRole('button', { name: /To link · 2/ })).toBeInTheDocument()
})

test('keys: 1 picks the first suggestion of the row in focus; Close their tickets now queues the sync', async ({ admin }) => {
  const { priya } = await accounts()
  await renderApp(PAGE, admin)
  const page = await screen.findByTestId('link-motherduck-accounts')
  const row = (await within(page).findAllByTestId('md-account'))[0]
  expect(row).toHaveAttribute('data-current', 'true')
  await userEvent.keyboard('1')
  await waitFor(async () => expect((await sql`select person from motherduck_account where row_id = 'md-priya'`)[0].person).toBe(priya))

  await userEvent.click(within(page).getByRole('button', { name: 'Close their tickets now' }))
  await waitFor(async () => expect(await sql`select 1 from background_job where method = 'sync_motherduck_accounts' and job_status = 'queued'`).not.toHaveLength(0))
  expect(await within(page).findByTestId('md-sync-queued')).toHaveTextContent(/queued/i)
})

test('verifier fixes: Unlink on the Linked tab; Esc leaves the search so the keys work again', async ({ admin }) => {
  const { priya, done } = await accounts()
  await renderApp(PAGE, admin)
  const page = await screen.findByTestId('link-motherduck-accounts')
  await userEvent.click(await within(page).findByRole('button', { name: /Linked · 1/ }))
  const linked = (await within(page).findAllByTestId('md-account'))[0]
  await userEvent.click(within(linked).getByRole('button', { name: 'Unlink' }))
  await waitFor(async () => expect((await sql`select person from motherduck_account where row_id = 'md-done'`)[0].person).toBeNull())
  // Still on the Linked tab, with Relink, until the page is left.
  const unlinked = await within(page).findByTestId('md-unlinked-now')
  expect(unlinked).toHaveTextContent('Unlinked from Done Person')
  await userEvent.click(within(unlinked).getByRole('button', { name: 'Relink' }))
  await waitFor(async () => expect((await sql`select person from motherduck_account where row_id = 'md-done'`)[0].person).toBe(done))
  // Relinked: it reads as linked again, once the list is read back.
  await userEvent.click(await within(page).findByRole('button', { name: 'Unlink' }))
  await within(page).findByTestId('md-unlinked-now')

  await userEvent.click(within(page).getByRole('button', { name: /To link/ }))
  await within(page).findAllByTestId('md-account')
  await userEvent.keyboard('/')
  expect(within(page).getByRole('combobox', { name: 'Someone else for done_one' })).toHaveFocus()
  await userEvent.keyboard('Pri')
  await userEvent.keyboard('{Escape}')
  expect(within(page).getByRole('combobox', { name: 'Someone else for done_one' })).not.toHaveFocus()
  await userEvent.keyboard('{ArrowDown}1')
  await waitFor(async () => expect((await sql`select person from motherduck_account where row_id = 'md-priya'`)[0].person).toBe(priya))
})

test('the Person picker links anyone else; a click or ↑ moves the highlight; a save that fails says so', async ({ admin }) => {
  const { done } = await accounts()
  await renderApp(PAGE, admin)
  const page = await screen.findByTestId('link-motherduck-accounts')
  const rows = await within(page).findAllByTestId('md-account')
  // The account is gone before its save: the page names it and keeps it to link.
  // First, while no other save is in flight to disable the suggestions.
  await sql`delete from motherduck_account where row_id = 'md-priya'`
  await userEvent.click(within(rows[0]).getAllByTestId('md-suggestion')[0])
  expect(await within(page).findByText(/^priya: /)).toBeInTheDocument()

  // A click on a row makes it the highlighted one; ↑ moves back.
  await userEvent.click(within(rows[1]).getByText('zed_nobody'))
  expect(rows[1]).toHaveAttribute('data-current', 'true')
  await userEvent.keyboard('{ArrowUp}')
  expect(rows[0]).toHaveAttribute('data-current', 'true')

  const picker = await within(rows[1]).findByRole('combobox', { name: 'Someone else for zed_nobody' })
  await userEvent.click(picker)
  await userEvent.type(picker, 'Done')
  await userEvent.click(await waitFor(() => screen.getAllByTestId('link-option').find((o) => o.textContent?.includes('Done Person'))!))
  await waitFor(async () => expect((await sql`select person from motherduck_account where row_id = 'md-zed'`)[0].person).toBe(done))
})

// #1396 option A: a review ticket's "Link in Featherbase" opens the screen on its own account.
test('?account= opens on that account: highlighted under To link, or on the Linked tab once it is linked', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-zed`, admin)
  const page = await screen.findByTestId('link-motherduck-accounts')
  await waitFor(() => expect(within(page).getAllByTestId('md-account').find((r) => r.getAttribute('data-current'))?.getAttribute('data-username')).toBe('zed_nobody'))
  await userEvent.keyboard('{ArrowUp}')
  expect(within(page).getAllByTestId('md-account').find((r) => r.getAttribute('data-current'))?.getAttribute('data-username')).toBe('priya')
})

test('?account= of a linked account opens the Linked tab on it', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-done`, admin)
  const page = await screen.findByTestId('link-motherduck-accounts')
  expect(await within(page).findByRole('button', { name: /Linked · 1/ })).toHaveAttribute('aria-pressed', 'true')
  expect((await within(page).findAllByTestId('md-account'))[0]).toHaveAttribute('data-current', 'true')
})

test('?account= naming no account opens the screen as usual', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-unknown`, admin)
  const page = await screen.findByTestId('link-motherduck-accounts')
  expect(await within(page).findByRole('button', { name: /To link · 2/ })).toHaveAttribute('aria-pressed', 'true')
  expect((await within(page).findAllByTestId('md-account'))[0]).toHaveAttribute('data-current', 'true')
})

const scenario = scenarioFor(test, 'motherduck-accounts')
scenario('A shared login is removed', async ({ admin }, step) => {
  const change = async () => (await sql`select reason, asked_by, our_team, ticket from motherduck_account_change where row_id = 'mdc-1'`)[0]
  let bala!: string
  await step(/^the account "store_shared" was found Removed/, async () => {
    bala = await makePerson({ full_name: 'Bala Kumar', email: 'bala-1919@example.test' })
    await sql`insert into motherduck_account (row_id, username, account_status, service_account, removed_on) values ('md-shared', 'store_shared', 'Removed', false, '2026-11-25')`
    await sql`insert into motherduck_account_change (row_id, summary, account, change_kind, found_on) values ('mdc-1', 'store_shared \u00b7 Removed', 'md-shared', 'Removed', '2026-11-25')`
  })
  await step(/^a System Manager opens Needs a reason/, async () => {
    await renderApp(PAGE, admin)
    await onScreen().clickButton('Needs a reason \u00b7 1').assertText('Removed \u00b7 found 25-Nov-2026')
    const row = within(await screen.findByTestId('md-change'))
    await onScreen().selectOption('Reason', 'Shared Login')
    await userEvent.type(row.getByRole('combobox', { name: 'Asked by' }), 'Bala')
    await userEvent.click(await screen.findByRole('button', { name: /Bala Kumar/ }))
    await userEvent.click(row.getByRole('checkbox', { name: 'Our team made this change' }))
    expect(row.getByRole('textbox', { name: 'Ticket' })).toHaveValue('')
    await onScreen().clickButton('Save Reason')
  })
  await step(/^it is saved, says that there is no ticket yet/, async () => {
    await onScreen().assertText('Shared Login \u00b7 no ticket yet').assertText('Needs a reason \u00b7 0')
    expect(await change()).toEqual({ reason: 'Shared Login', asked_by: bala, our_team: true, ticket: null })
  })
  await step('the record of "store_shared" lists the change', async () => {
    const { cleanup } = await import('@testing-library/react')
    cleanup()
    await renderApp('/featherbase/admin/table/motherduck-account/row/md-shared', admin)
    await userEvent.click(await screen.findByRole('tab', { name: 'Links' }))
    expect(await screen.findAllByRole('link', { name: /store_shared \u00b7 Removed/ })).not.toHaveLength(0)
  })
})
