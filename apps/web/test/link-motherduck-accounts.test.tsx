// #1396, #1922: Link MotherDuck Accounts, as a System Manager works through it: a queue of logins, and the one open beside
// it with who it may belong to, the checks on the one picked, and the decision.
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react'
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

const queue = () => screen.getAllByTestId('md-account').map((r) => r.getAttribute('data-username'))
const current = () => screen.getByTestId('md-review').getAttribute('data-username')
const personOf = async (id: string) => (await sql`select person from motherduck_account where row_id = ${id}`)[0].person

test('the queue lists the logins to review, each filter its own; the one open shows its login and who it may be', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await onScreen().assertText('2 to review').assertText('To Review · 2')
  expect(queue()).toEqual(['priya', 'zed_nobody'])
  expect(current()).toBe('priya')
  const login = screen.getByRole('region', { name: 'The MotherDuck login' })
  for (const words of ['Priya R', 'priya@elsewhere.example', 'No domains are listed yet', 'FT-1396A']) expect(login).toHaveTextContent(words)
  expect(screen.getAllByTestId('md-candidate').map((r) => within(r).getAllByRole('cell')[1]!.textContent)).toEqual(
    ['Priya Raman', 'Priyanka S'])
  await onScreen().clickButton('Linked · 1').assertText('Done Person')
  expect(queue()).toEqual(['done_one'])
  await onScreen().clickButton('Service Accounts · 1')
  await waitFor(() => expect(queue()).toEqual(['loader_bot']))
})

test('picking saves nothing; a doubtful pick waits for a reason; the next login opens, and the last can be opened again and unlinked', async ({ admin }) => {
  const { priya } = await accounts()
  await renderApp(PAGE, admin)
  await onScreen().clickButton('Pick Priya Raman').assertText('Checks on Priya Raman').assertText('Only the name is alike')
  const save = screen.getByRole('button', { name: 'Link to Priya Raman' })
  expect(save).toBeDisabled()
  expect(await personOf('md-priya')).toBeNull()
  await onScreen().fillIn('Reason', 'Asked her').clickButton('Link to Priya Raman').assertText('priya is linked to Priya Raman').assertText('To Review · 1')
  expect(await personOf('md-priya')).toBe(priya)
  expect(current()).toBe('zed_nobody')
  await onScreen().clickButton('Open It Again')
  await waitFor(() => expect(current()).toBe('priya'))
  expect(screen.getByRole('button', { name: 'Pick Priya Raman' })).toHaveAttribute('aria-pressed', 'true')
  await onScreen().clickButton('Unlink').assertText('priya is back under To Review').assertText('To Review · 2')
  expect(await personOf('md-priya')).toBeNull()
})

test('Don’t Link: one of five reasons and a note, then the login is under Not Linked, and can be put back to review', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await onScreen().clickButton('Don’t Link')
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  expect(within(screen.getByRole('group', { name: 'Why it will not be linked' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Resigned', 'Consultant', 'Vendor', 'Shared Login', 'Service Account'])
  await onScreen().assertText('Why it will not be linked').assertText('Pick one.')
  await onScreen().clickButton('Vendor').refuteText('Pick one.').fillIn('Note (optional)', 'Sends the stock files').clickButton('Save as Vendor')
    .assertText('priya will not be linked: Vendor').assertText('Not Linked · 1').assertText('To Review · 1').assertText('1 to review')
  expect((await sql`select outside_kind, person from motherduck_account where row_id = 'md-priya'`)[0]).toEqual({ outside_kind: 'Vendor', person: null })
  await onScreen().clickButton('Open It Again').assertText('Sends the stock files').clickButton('Put Back to Review').assertText('priya is back under To Review').assertText('To Review · 2')
  expect((await sql`select outside_kind from motherduck_account where row_id = 'md-priya'`)[0].outside_kind).toBeNull()
})

test('Not Linked shows each login’s reason and status, and warns where a resigned person’s login still works', async ({ admin }) => {
  await sql`insert into motherduck_account (row_id, username, account_status, service_account, outside_kind) values
    ('md-a', 'asha_md', 'Active', false, 'Resigned'), ('md-b', 'bala_md', 'Deprovisioned', false, 'Resigned'), ('md-c', 'chitra_md', 'Active', false, 'Consultant')`
  await renderApp(PAGE, admin)
  await onScreen().assertText('Every login a person uses is reviewed.').clickButton('Not Linked · 3')
  await waitFor(() => expect(queue()).toEqual(['asha_md', 'bala_md', 'chitra_md']))
  expect(screen.getAllByTestId('md-account').map((r) => [...r.children].slice(1).map((part) => part.textContent))).toEqual(
    [['Resigned', 'Still active in MotherDuck'], ['Resigned', 'Deprovisioned'], ['Consultant', 'Active']])
  expect(screen.getByRole('region', { name: 'The MotherDuck login' })).toHaveTextContent('Still active in MotherDuck')
})

test('a resigned person’s login that came back says so in the queue and on the login', async ({ admin }) => {
  await accounts()
  await sql`update motherduck_account set came_back_on = '2026-12-30' where row_id = 'md-priya'`
  await renderApp(PAGE, admin)
  await onScreen().assertText('Back after Resigned').assertText('It was marked Resigned, but MotherDuck had it active again on 30-Dec-2026.')
})

test('a ticket that is too long is said on the ticket', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await onScreen().clickButton('Don’t Link').clickButton('Resigned')
  await userEvent.click(screen.getByRole('textbox', { name: 'Ticket (optional)' }))
  await userEvent.paste('x'.repeat(2001))
  await onScreen().clickButton('Save as Resigned').assertText('Keep it under 2,000 characters')
  expect(screen.getByRole('textbox', { name: 'Ticket (optional)' })).toBeInvalid()
})

test('Resigned on a login that still works is said before it is saved, and answers why another went', async ({ admin }) => {
  await accounts()
  await sql`insert into motherduck_account_change (row_id, summary, account, change_kind, found_on) values ('mdc-9', 'zed_nobody · Switched Off', 'md-zed', 'Switched Off', '2026-12-20')`
  await renderApp(PAGE, admin)
  await onScreen().clickButton('Don’t Link').clickButton('Resigned').assertText('This login still works. Switch it off in MotherDuck too.')
  await onScreen().clickButton('Vendor').refuteText('This login still works').clickButton('Skip for Now')
  await waitFor(() => expect(current()).toBe('zed_nobody'))
  await onScreen().assertText('Needs a reason · 1').clickButton('Don’t Link').clickButton('Resigned').refuteText('This login still works')
    .clickButton('Save as Resigned').assertText('Needs a reason · 0')
})

test('someone else is checked like the others; a login gone since is said, and stays', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-zed`, admin)
  await waitFor(() => expect(current()).toBe('zed_nobody'))
  await userEvent.type(screen.getByRole('combobox', { name: 'Someone else' }), 'Done')
  await userEvent.click(await screen.findByRole('button', { name: /Done Person/ }))
  await onScreen().assertText('Neither the name nor the email leads to Done Person').fillIn('Reason', 'Says so')
  await sql`delete from motherduck_account where row_id = 'md-zed'`
  await onScreen().clickButton('Link to Done Person')
  await waitFor(() => expect(within(screen.getByRole('region', { name: 'Your decision' })).getByRole('alert')).toBeInTheDocument())
  expect(current()).toBe('zed_nobody')
})

test('↑ and ↓ move through the queue, but not while typing; Skip goes on; Close their tickets now queues the sync', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await waitFor(() => expect(current()).toBe('priya'))
  await userEvent.keyboard('{ArrowDown}')
  expect(current()).toBe('zed_nobody')
  await userEvent.keyboard('{ArrowUp}')
  expect(current()).toBe('priya')
  await userEvent.type(screen.getByRole('combobox', { name: 'Someone else' }), 'j')
  expect(current()).toBe('priya')
  await onScreen().clickButton('Pick Priya Raman').clickButton('Skip for Now')
  await waitFor(() => expect(current()).toBe('zed_nobody'))
  await onScreen().clickButton('Close their tickets now')
  await waitFor(async () => expect(await sql`select 1 from background_job where method = 'sync_motherduck_accounts' and job_status = 'queued'`).not.toHaveLength(0))
  expect(await screen.findByTestId('md-sync-queued')).toHaveTextContent(/queued/i)
})

test('what is picked and written on a login stays through ↓, and through a change made elsewhere', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await onScreen().clickButton('Don’t Link').clickButton('Shared Login').fillIn('Note (optional)', 'Used by the counter')
  screen.getByRole('button', { name: 'Shared Login' }).focus()
  await userEvent.keyboard('{ArrowDown}')
  expect(current()).toBe('priya')
  // The daily sync writes the account meanwhile, and the list is read again.
  await sql`update motherduck_account set updated_at = now() + interval '1 second', roles = 'readers_changed' where row_id = 'md-priya'`
  await onScreen().clickButton('Close their tickets now')
  window.dispatchEvent(new Event('visibilitychange'))
  await onScreen().assertText('readers_changed')
  expect(screen.getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('Used by the counter')
  await onScreen().clickButton('Save as Shared Login').assertText('priya will not be linked: Shared Login')
  expect((await sql`select outside_kind from motherduck_account where row_id = 'md-priya'`)[0].outside_kind).toBe('Shared Login')
})

test('?account= opens that login on its own tab; one naming no login opens the queue as usual', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-done`, admin)
  await waitFor(() => expect(current()).toBe('done_one'))
  expect(screen.getByRole('button', { name: /Linked · 1/ })).toHaveAttribute('aria-pressed', 'true')
  cleanup()
  await renderApp(`${PAGE}?account=md-unknown`, admin)
  await waitFor(() => expect(current()).toBe('priya'))
})

test('an outside email is marked in the queue and suggests not linking it; the reason, who asked and the ticket are in the history beside it', async ({ admin }) => {
  await accounts()
  const bala = await makePerson({ full_name: 'Bala Kumar', email: 'bala-1922@example.test' })
  await sql`insert into group_email_domain (row_id, domain, legal_company) values ('d1', 'lakeside.example', 'Lakeside Fashions')`
  await renderApp(PAGE, admin)
  await onScreen().assertText('Outside email: elsewhere.example').assertText('Not one of the group’s domains').assertText('Suggested')
  await onScreen().clickButton('Pick Priya Raman')
  expect((await screen.findByTestId('md-checks')).querySelector('[data-tone="wrong"]')).toHaveTextContent("The email is at elsewhere.example, not one of the group's domains")
  await onScreen().clickButton('Don’t Link').clickButton('Consultant').fillIn('Note (optional)', 'Works on the store reports').fillIn('Ticket (optional)', 'https://tickets.example/12')
  await userEvent.type(screen.getByRole('combobox', { name: 'Asked by (optional)' }), 'Bala')
  await userEvent.click(await screen.findByRole('button', { name: /Bala Kumar/ }))
  await onScreen().clickButton('Save as Consultant').assertText('priya will not be linked: Consultant').clickButton('Open It Again')
  const told = await screen.findByText(/gave the reason for Marked Consultant/)
  expect(told).toHaveTextContent('Works on the store reports · asked by Bala Kumar · ticket https://tickets.example/12')
  expect(within(told).getByRole('link', { name: 'Bala Kumar' })).toHaveAttribute('href', expect.stringContaining(bala))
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
    cleanup()
    await renderApp('/featherbase/admin/table/motherduck-account/row/md-shared', admin)
    await userEvent.click(await screen.findByRole('tab', { name: 'Links' }))
    expect(await screen.findAllByRole('link', { name: /store_shared \u00b7 Removed/ })).not.toHaveLength(0)
  })
})
