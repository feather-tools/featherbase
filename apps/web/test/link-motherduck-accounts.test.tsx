// #1396, #1922, #2021: Link MotherDuck Accounts, as a System Manager works through it: every login on the shared list, by
// where it stands, and the one open beside it with who it may belong to, what speaks against each, and the decision.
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

/** The logins listed under a heading, in order. */
const listed = (group: string) => { const under = screen.queryByRole('rowgroup', { name: group }); return under ? within(under).getAllByTestId('row').map((row) => row.getAttribute('data-row')!.replace('md-', '')) : [] }
const reads = (group: string, logins: string[]) => waitFor(() => expect(listed(group)).toEqual(logins))
const row = (id: string) => document.querySelector<HTMLElement>(`[data-testid=row][data-row="${id}"]`)!
/** Two clicks on one row at once give it the whole page. A person who opens a login a second time is not that quick. */
const clicked: Record<string, number> = {}
const open = async (id: string) => {
  await waitFor(() => expect(row(id)).toBeInTheDocument())
  await new Promise((done) => setTimeout(done, Math.max(0, (clicked[id] ?? 0) + 500 - Date.now())))
  await userEvent.click(row(id)); clicked[id] = Date.now()
  await shows(id)
}
const current = () => screen.queryByTestId('md-review')?.getAttribute('data-username')
const NAMES: Record<string, string> = { 'md-priya': 'priya', 'md-zed': 'zed_nobody', 'md-done': 'done_one' }
const shows = (id: string) => waitFor(() => expect(current()).toBe(NAMES[id] ?? id.replace('md-', '')))
const choose = (name: string) => userEvent.click(screen.getByRole('radio', { name }))
const DONT = 'Don’t link it'
/** Leaves the field that is being written in, as a click beside it does. */
const leaveField = () => (document.activeElement as HTMLElement | null)?.blur()
const personOf = async (id: string) => (await sql`select person from motherduck_account where row_id = ${id}`)[0].person
const kindOf = async (id: string) => (await sql`select outside_kind from motherduck_account where row_id = ${id}`)[0].outside_kind

test('the logins are listed by where they stand; the one open shows its login and who it may be', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await reads('To Review', ['priya', 'zed'])
  expect(listed('Linked')).toEqual(['done'])
  expect(listed('Service Accounts')).toEqual(['bot'])
  expect(screen.queryByTestId('md-review')).toBeNull()
  expect(row('md-priya')).toHaveTextContent('Maybe')
  expect(within(row('md-priya')).getByRole('link', { name: 'Priya Raman' })).toBeInTheDocument()
  // A person's name leads to that person; it does not open the login it is named on.
  await userEvent.click(within(row('md-priya')).getByRole('link', { name: 'Priya Raman' }), { pointerEventsCheck: 0 })
  expect(screen.queryByTestId('md-review')).toBeNull()
  expect(row('md-zed')).toHaveTextContent('Nobody found')
  expect(within(row('md-done')).getByRole('link', { name: 'Done Person' })).toBeInTheDocument()
  await open('md-priya')
  const login = screen.getByTestId('beside')
  for (const words of ['Priya R', 'priya@elsewhere.example', 'no domains are listed yet', 'FT-1396A', 'the sync closes it once this is decided']) expect(login).toHaveTextContent(words)
  expect(within(login).getByRole('link', { name: 'Group Email Domains' })).toHaveAttribute('href', '/featherbase/admin/table/group-email-domain')
  expect(within(login).getByRole('link', { name: 'FT-1396A' })).toBeInTheDocument()
  expect(within(login).getAllByRole('radio').map((each) => each.getAttribute('aria-label'))).toEqual(['Priya Raman', 'Priyanka S', DONT])
})

test('#1772 whoever holds the job is told that someone has an email they may not read, not that there is none', async ({ admin, createUser }) => {
  await accounts()
  await makePerson({ full_name: 'Priya Rao', email: 'priya.rao@lakeside.example' })
  const asha = await createUser({ roles: [], fullName: 'Asha Menon' })
  await admin.post('/api/app_rights/allow', { person: asha.user, app: 'admin', duty: 'link_motherduck_accounts' })
  await renderApp(PAGE, asha)
  await open('md-priya')
  const line = (await screen.findByRole('radio', { name: 'Priya Rao' })).closest('label')!
  expect(line).toHaveTextContent('Email not shown to you')
  expect(line).toHaveTextContent('Priya Rao has another email here')
  // She may open neither people nor tickets, so their names are words and not links that would be refused.
  const page = within(screen.getByTestId('link-motherduck-accounts'))
  for (const closed of ['Priya Rao', 'Done Person', 'FT-1396A']) {
    expect(page.getAllByText(closed).length).toBeGreaterThan(0)
    expect(page.queryByRole('link', { name: new RegExp(closed) })).toBeNull()
  }
  expect(screen.getByTestId('link-motherduck-accounts')).not.toHaveTextContent('priya.rao@lakeside.example')
})

test('picking saves nothing; a doubtful pick waits for a reason; the next login opens, and a linked one can be unlinked', async ({ admin }) => {
  const { priya } = await accounts()
  await renderApp(PAGE, admin)
  await open('md-priya')
  await onScreen().assertText('Only the name is alike')
  await choose('Priya Raman')
  expect(screen.getByRole('button', { name: 'Link To Priya Raman' })).toBeDisabled()
  expect(await personOf('md-priya')).toBeNull()
  await onScreen().fillIn('Reason', 'Asked her').clickButton('Link To Priya Raman').assertText('priya is linked to Priya Raman')
  expect(await personOf('md-priya')).toBe(priya)
  await shows('md-zed')
  await reads('To Review', ['zed'])
  await open('md-priya')
  expect(screen.getByRole('radio', { name: 'Priya Raman' })).toBeChecked()
  await onScreen().clickButton('Unlink').fillIn('Reason (Optional)', 'It was not hers').clickButton('Unlink').assertText('priya is back under To Review')
  await reads('To Review', ['priya', 'zed'])
  expect(await personOf('md-priya')).toBeNull()
  expect(current()).toBe('priya')
  await onScreen().assertText('It was not hers')
})

test('Don’t Link: one of five reasons and a note, then the login is under Not Linked, and can be put back to review', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await open('md-priya')
  await choose(DONT)
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  expect(within(screen.getByRole('group', { name: 'Why it will not be linked' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Resigned', 'Consultant', 'Vendor', 'Shared Login', 'Service Account'])
  await onScreen().assertText('Why It Will Not Be Linked').assertText('Pick one.')
  await onScreen().clickButton('Vendor').refuteText('Pick one.').fillIn('Note (Optional)', 'Sends the stock files').clickButton('Save As Vendor').assertText('priya will not be linked: Vendor')
  await reads('Not Linked', ['priya'])
  await reads('To Review', ['zed'])
  expect((await sql`select outside_kind, person from motherduck_account where row_id = 'md-priya'`)[0]).toEqual({ outside_kind: 'Vendor', person: null })
  await open('md-priya')
  await onScreen().assertText('Sends the stock files').clickButton('Put Back To Review').clickButton('Put Back To Review').assertText('priya is back under To Review')
  await reads('To Review', ['priya', 'zed'])
  expect(await kindOf('md-priya')).toBeNull()
})

test('Undo takes the place of opening it again: the decision is taken back, and the one before it stands', async ({ admin }) => {
  const { done } = await accounts()
  await renderApp(`${PAGE}?account=md-done`, admin)
  await shows('md-done')
  await choose(DONT)
  await onScreen().clickButton('Consultant').clickButton('Save As Consultant').assertText('done_one will not be linked: Consultant')
  await reads('Not Linked', ['done'])
  expect(await personOf('md-done')).toBeNull()
  await onScreen().clickButton('Undo')
  await reads('Linked', ['done'])
  expect(await personOf('md-done')).toBe(done)
  expect(await kindOf('md-done')).toBeNull()
})

test('Undo leaves a login that somebody else changed since, and says so', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-priya`, admin)
  await shows('md-priya')
  await choose(DONT)
  await onScreen().clickButton('Vendor').clickButton('Save As Vendor').assertText('priya will not be linked: Vendor')
  await sql`update motherduck_account set outside_kind = 'Consultant', updated_at = now() + interval '1 second' where row_id = 'md-priya'`
  await onScreen().clickButton('Undo').assertText('priya has been changed since, so it was not undone')
  expect(await kindOf('md-priya')).toBe('Consultant')
})

test('Not Linked shows each login’s reason and status, and warns where a resigned person’s login still works', async ({ admin }) => {
  await sql`insert into motherduck_account (row_id, username, account_status, service_account, outside_kind) values
    ('md-a', 'asha_md', 'Active', false, 'Resigned'), ('md-b', 'bala_md', 'Deprovisioned', false, 'Resigned'), ('md-c', 'chitra_md', 'Active', false, 'Consultant')`
  await renderApp(PAGE, admin)
  await reads('Not Linked', ['a', 'b', 'c'])
  expect(listed('To Review')).toEqual([])
  const says = [['Resigned', 'Still active in MotherDuck'], ['Resigned', 'Deprovisioned'], ['Consultant']]
  for (const [i, id] of ['md-a', 'md-b', 'md-c'].entries()) for (const words of says[i]!) expect(row(id)).toHaveTextContent(words)
  for (const word of ['Still active', 'Deprovisioned']) expect(row('md-c')).not.toHaveTextContent(word)
  await userEvent.click(row('md-a'))
  await waitFor(() => expect(current()).toBe('asha_md'))
  expect(screen.getByTestId('beside')).toHaveTextContent('Still active in MotherDuck')
  await userEvent.click(row('md-c'))
  await waitFor(() => expect(current()).toBe('chitra_md'))
  expect(screen.getByTestId('beside')).toHaveTextContent('Active, not known since when')
})

test('a resigned person’s login that came back says so in the list and on the login', async ({ admin }) => {
  await accounts()
  await sql`update motherduck_account set came_back_on = '2026-12-30' where row_id = 'md-priya'`
  await renderApp(PAGE, admin)
  await waitFor(() => expect(row('md-priya')).toHaveTextContent('Back after Resigned'))
  await open('md-priya')
  await onScreen().assertText('It was marked Resigned, but MotherDuck had it active again on 30-Dec-2026.')
})

test('a ticket that is too long is said on the ticket', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-priya`, admin)
  await shows('md-priya')
  await choose(DONT)
  await onScreen().clickButton('Resigned')
  await userEvent.click(screen.getByRole('textbox', { name: 'Ticket (Optional)' }))
  await userEvent.paste('x'.repeat(2001))
  await onScreen().clickButton('Save As Resigned').assertText('Keep it under 2,000 characters')
  expect(screen.getByRole('textbox', { name: 'Ticket (Optional)' })).toBeInvalid()
  expect(current()).toBe('priya')
})

test('Resigned on a login that still works is said before it is saved, and answers why another went', async ({ admin }) => {
  await accounts()
  await sql`insert into motherduck_account_change (row_id, summary, account, change_kind, found_on) values ('mdc-9', 'zed_nobody · Switched Off', 'md-zed', 'Switched Off', '2026-12-20')`
  await renderApp(`${PAGE}?account=md-priya`, admin)
  await shows('md-priya')
  await choose(DONT)
  await onScreen().clickButton('Resigned').assertText('This login still works. Switch it off in MotherDuck too.')
  await onScreen().clickButton('Vendor').refuteText('This login still works').assertText('Changes · 1')
  await open('md-zed')
  await choose(DONT)
  await onScreen().clickButton('Resigned').refuteText('This login still works').clickButton('Save As Resigned').refuteText('Changes · 1')
  expect((await sql`select reason from motherduck_account_change where row_id = 'mdc-9'`)[0].reason).toBe('Left')
  await onScreen().clickButton('Undo').assertText('Changes · 1')
})

test('someone else is checked like the others; a login gone since is said, and stays', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-zed`, admin)
  await shows('md-zed')
  await userEvent.type(screen.getByRole('combobox', { name: 'Someone else' }), 'Done')
  await userEvent.click(await screen.findByRole('button', { name: /Done Person/ }))
  await onScreen().assertText('Neither the name nor the email leads to Done Person').fillIn('Reason', 'Says so')
  await sql`delete from motherduck_account where row_id = 'md-zed'`
  await onScreen().clickButton('Link To Done Person')
  // The list is read again, and it is not there any more: that is what the place of the open login says.
  await onScreen().assertText('This login is not here')
  expect(listed('To Review')).toEqual(['priya'])
})

test('a login changed meanwhile is not decided over: that is said, and what was written stays', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-priya`, admin)
  await shows('md-priya')
  await choose(DONT)
  await onScreen().clickButton('Vendor').fillIn('Note (Optional)', 'Sends the stock files')
  await sql`update motherduck_account set outside_kind = 'Consultant', updated_at = now() + interval '1 second' where row_id = 'md-priya'`
  await onScreen().clickButton('Save As Vendor').assertText('Somebody else changed it meanwhile, so nothing was saved.')
  await reads('Not Linked', ['priya'])
  expect(await kindOf('md-priya')).toBe('Consultant')
  expect(screen.getByRole('textbox', { name: 'Note (Optional)' })).toHaveValue('Sends the stock files')
  // Before it is saved over what they decided, it says what that is.
  expect(screen.getByTestId('md-now')).toHaveTextContent('Now not linked: Consultant.')
})

test('a login that is not linked says why as it is opened, and another reason can be chosen there', async ({ admin }) => {
  await accounts()
  await sql`update motherduck_account set outside_kind = 'Vendor' where row_id = 'md-priya'`
  await renderApp(`${PAGE}?account=md-priya`, admin)
  await shows('md-priya')
  const why = () => within(screen.getByRole('group', { name: 'Why it will not be linked' }))
  expect(why().getByRole('button', { name: 'Vendor' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('form', { name: 'Your decision' })).toBeNull()
  await userEvent.click(why().getByRole('button', { name: 'Consultant' }))
  await onScreen().clickButton('Save As Consultant').assertText('priya will not be linked: Consultant')
  expect(await kindOf('md-priya')).toBe('Consultant')
})

test('a program’s account is not marked along with others', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await reads('Service Accounts', ['bot'])
  await tick('md-priya')
  expect(screen.getByRole('button', { name: 'Don’t Link' })).toBeEnabled()
  await tick('md-bot')
  expect(screen.getByRole('button', { name: 'Don’t Link' })).toBeDisabled()
})

test('↑ and ↓ move through the list, but not while typing; Close Their Tickets Now queues the sync, also where there is no room for its words', async ({ admin }) => {
  await accounts()
  await renderApp(PAGE, admin)
  await open('md-priya')
  await userEvent.keyboard('{ArrowDown}')
  await shows('md-zed')
  await userEvent.keyboard('{ArrowUp}')
  await shows('md-priya')
  await userEvent.type(screen.getByRole('combobox', { name: 'Someone else' }), 'j{ArrowDown}')
  expect(current()).toBe('priya')
  await onScreen().clickButton('Close Their Tickets Now')
  await waitFor(async () => expect(await sql`select 1 from background_job where method = 'sync_motherduck_accounts' and job_status = 'queued'`).not.toHaveLength(0))
  await onScreen().assertText('The sync is queued; see Jobs for its run.')
})

test('what is picked and written on a login stays through a change made elsewhere, and through its full page', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-priya`, admin)
  await shows('md-priya')
  await choose(DONT)
  await onScreen().clickButton('Shared Login').fillIn('Note (Optional)', 'Used by the counter')
  // The daily sync writes the account meanwhile, and the list is read again.
  await sql`update motherduck_account set updated_at = now() + interval '1 second', roles = 'readers_changed' where row_id = 'md-priya'`
  window.dispatchEvent(new Event('visibilitychange'))
  await onScreen().assertText('readers_changed').clickButton('Open Full Page')
  expect(await screen.findByTestId('full-page')).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Note (Optional)' })).toHaveValue('Used by the counter')
  await onScreen().clickButton('Save As Shared Login').assertText('priya will not be linked: Shared Login')
  expect(await kindOf('md-priya')).toBe('Shared Login')
})

test('?account= opens that login whatever it stands under; one naming no login says so, beside the list', async ({ admin }) => {
  await accounts()
  await renderApp(`${PAGE}?account=md-done`, admin)
  await shows('md-done')
  expect(listed('Linked')).toEqual(['done'])
  cleanup()
  await renderApp(`${PAGE}?account=md-unknown`, admin)
  await onScreen().assertText('This login is not here')
  await reads('To Review', ['priya', 'zed'])
})

test('an outside email is marked in the list and suggests not linking it; the reason, who asked and the ticket are in the history beside it', async ({ admin }) => {
  await accounts()
  const bala = await makePerson({ full_name: 'Bala Kumar', email: 'bala-1922@example.test' })
  await sql`insert into group_email_domain (row_id, domain, legal_company) values ('d1', 'lakeside.example', 'Lakeside Fashions')`
  await renderApp(PAGE, admin)
  await waitFor(() => expect(row('md-priya')).toHaveTextContent('Outside email'))
  await open('md-priya')
  expect(screen.getByTestId('md-email')).toHaveTextContent('priya@elsewhere.example · not one of the group’s domains')
  expect(screen.getByTestId('md-dont-link')).toHaveTextContent('Suggested')
  expect(screen.getAllByTestId('md-candidate')[0]!.querySelector('[data-testid=md-check][data-tone="wrong"]')).toHaveTextContent("The email is at elsewhere.example, not one of the group's domains")
  await choose(DONT)
  await onScreen().clickButton('Consultant').fillIn('Note (Optional)', 'Works on the store reports').fillIn('Ticket (Optional)', 'https://tickets.example/12')
  await userEvent.type(screen.getByRole('combobox', { name: 'Asked By (Optional)' }), 'Bala')
  await userEvent.click(await screen.findByRole('button', { name: /Bala Kumar/ }))
  await onScreen().clickButton('Save As Consultant').assertText('priya will not be linked: Consultant')
  await open('md-priya')
  const told = await screen.findByText(/gave the reason for Marked Consultant/)
  expect(told).toHaveTextContent('Works on the store reports · asked by Bala Kumar · ticket https://tickets.example/12')
  expect(within(told).getByRole('link', { name: 'Bala Kumar' })).toHaveAttribute('href', expect.stringContaining(bala))
})

test('a change somebody had begun to explain is gone on from; an explained one says what was said, and its login opens here', async ({ admin }) => {
  await accounts()
  const bala = await makePerson({ full_name: 'Bala Kumar' })
  await sql`insert into motherduck_account_change (row_id, summary, account, change_kind, found_on, reason, details, asked_by, our_team) values
    ('mdc-1', 'zed_nobody · Switched Off', 'md-zed', 'Switched Off', '2026-12-20', null, 'Said on the phone', ${bala}, false),
    ('mdc-2', 'priya · Added', 'md-priya', 'Added', '2026-12-01', 'Needs Access', 'For the stock report', ${bala}, true)`
  await renderApp(PAGE, admin)
  await onScreen().clickButton('Changes · 1')
  await waitFor(() => expect(within(screen.getByRole('rowgroup', { name: 'Needs A Reason' })).getAllByTestId('row')).toHaveLength(1))
  await userEvent.click(row('mdc-1'))
  expect(await screen.findByRole('textbox', { name: 'Details (Optional)' })).toHaveValue('Said on the phone')
  await onScreen().selectOption('Reason', 'Left').clickButton('Save Reason').assertText('zed_nobody · Switched Off: Left')
  expect((await sql`select reason, details, asked_by from motherduck_account_change where row_id = 'mdc-1'`)[0]).toEqual({ reason: 'Left', details: 'Said on the phone', asked_by: bala })
  await onScreen().refuteText('Changes · 1').clickButton('Undo').assertText('Changes · 1')
  expect((await sql`select reason, details, asked_by from motherduck_account_change where row_id = 'mdc-1'`)[0]).toEqual({ reason: null, details: 'Said on the phone', asked_by: bala })
  await userEvent.click(row('mdc-2'))
  const beside = screen.getByTestId('beside')
  await waitFor(() => { for (const words of ['Needs Access', 'For the stock report', 'Our team', 'No ticket yet']) expect(beside).toHaveTextContent(words) })
  expect(within(beside).getByRole('link', { name: 'Bala Kumar' })).toBeInTheDocument()
  await userEvent.click(within(beside).getByRole('link', { name: 'priya' }))
  await shows('md-priya')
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
  await step(/^a System Manager opens that change/, async () => {
    await renderApp(PAGE, admin)
    await onScreen().clickButton('Changes \u00b7 1').assertText('25-Nov-2026')
    await userEvent.click(row('mdc-1'))
    const beside = within(await screen.findByTestId('beside'))
    expect(beside.getByTestId('md-change')).toHaveTextContent('store_shared \u00b7 Removed')
    await onScreen().selectOption('Reason', 'Shared Login')
    await userEvent.type(beside.getByRole('combobox', { name: 'Asked By' }), 'Bala')
    await userEvent.click(await screen.findByRole('button', { name: /Bala Kumar/ }))
    await userEvent.click(beside.getByRole('checkbox', { name: 'Our team made this change' }))
    expect(beside.getByRole('textbox', { name: 'Ticket (Optional)' })).toHaveValue('')
    await onScreen().clickButton('Save Reason')
  })
  await step(/^it is saved, says that there is no ticket yet/, async () => {
    await onScreen().assertText('Shared Login \u00b7 no ticket yet').refuteText('Changes \u00b7 1')
    expect(screen.queryByRole('rowgroup', { name: 'Needs A Reason' })).toBeNull()
    expect(await change()).toEqual({ reason: 'Shared Login', asked_by: bala, our_team: true, ticket: null })
  })
  await step('the record of "store_shared" lists the change', async () => {
    cleanup()
    await renderApp('/featherbase/admin/table/motherduck-account/row/md-shared', admin)
    await userEvent.click(await screen.findByRole('tab', { name: 'Links' }))
    expect(await screen.findAllByRole('link', { name: /store_shared \u00b7 Removed/ })).not.toHaveLength(0)
  })
})

scenario('From one login to the next', async ({ admin }, step) => {
  const note = () => screen.getByRole('textbox', { name: 'Note (Optional)' })
  await step(/^the logins "priya" and "zed_nobody"/, async () => { await accounts() })
  await step(/^a System Manager writes a note on "priya"/, async () => {
    await renderApp(PAGE, admin)
    await open('md-priya')
    await choose(DONT)
    await userEvent.type(note(), 'Sends the stock files')
    // While the field is being written in, the arrows are its own.
    await userEvent.keyboard('{ArrowDown}')
    expect(current()).toBe('priya')
    leaveField()
    await userEvent.keyboard('{ArrowDown}')
    await shows('md-zed')
    expect(row('md-priya')).toHaveTextContent('Not saved yet')
    await userEvent.keyboard('{ArrowUp}')
    await shows('md-priya')
  })
  await step('the note is still there', async () => expect(note()).toHaveValue('Sends the stock files'))
  await step(/^they save "priya" as a Vendor's/, async () => { await onScreen().clickButton('Vendor').clickButton('Save As Vendor').assertText('priya will not be linked: Vendor') })
  await step('"zed_nobody" opens', async () => { await shows('md-zed') })
})

/** Logins that are each somebody's by their email. */
async function plain(...names: string[]) {
  const people: Record<string, string> = {}
  for (const name of names) {
    people[name] = await makePerson({ full_name: `${name[0]!.toUpperCase()}${name.slice(1)} Menon`, email: `${name}@lakeside.example` })
    await sql`insert into motherduck_account (row_id, username, email, account_status, service_account) values (${`md-${name}`}, ${name}, ${`${name}@lakeside.example`}, 'Active', false)`
  }
  return people
}
const tick = async (...ids: string[]) => { for (const id of ids) await userEvent.click(within(row(id)).getByRole('checkbox')) }

scenario('Three logins are linked, and one was changed meanwhile', async ({ admin }, step) => {
  let people!: Record<string, string>
  await step(/^"asha", "bala" and "chitra" are to be reviewed/, async () => { people = await plain('asha', 'bala', 'chitra') })
  await step(/^a System Manager ticks the three/, async () => {
    await renderApp(PAGE, admin)
    await reads('To Review', ['asha', 'bala', 'chitra'])
    await tick('md-asha', 'md-bala', 'md-chitra')
    await onScreen().clickButton('Link To Their Match')
    const asks = within(await screen.findByRole('alertdialog', { name: 'Link 3 logins?' }))
    for (const name of ['asha', 'bala', 'chitra', 'Asha Menon', 'Bala Menon', 'Chitra Menon']) expect(asks.getByRole('link', { name })).toBeInTheDocument()
    expect(await personOf('md-asha')).toBeNull()
    await sql`update motherduck_account set outside_kind = 'Vendor', updated_at = now() + interval '1 second' where row_id = 'md-bala'`
    await userEvent.click(asks.getByRole('button', { name: 'Link' }))
  })
  await step(/^"asha" and "chitra" are linked/, async () => {
    await onScreen().assertText('2 logins linked. Not bala').assertText('bala was not linked: Somebody else changed it meanwhile')
    await reads('Linked', ['asha', 'chitra'])
    await reads('Not Linked', ['bala'])
    expect([await personOf('md-asha'), await personOf('md-chitra'), await personOf('md-bala'), await kindOf('md-bala')]).toEqual([people.asha, people.chitra, null, 'Vendor'])
  })
  await step('they undo it', async () => { await onScreen().clickButton('Undo') })
  await step(/^"asha" and "chitra" are to be reviewed again/, async () => {
    await reads('To Review', ['asha', 'chitra'])
    expect([await personOf('md-asha'), await personOf('md-chitra'), await kindOf('md-bala')]).toEqual([null, null, 'Vendor'])
  })
})

scenario('One of the ticked logins has a doubt', async ({ admin }, step) => {
  await step(/^"asha" has the email of one person/, async () => { await plain('asha'); await accounts() })
  await step('a System Manager ticks both', async () => {
    await renderApp(PAGE, admin)
    await reads('To Review', ['asha', 'priya', 'zed'])
    await tick('md-asha')
    expect(screen.getByRole('button', { name: 'Link To Their Match' })).toBeEnabled()
    await tick('md-priya')
  })
  await step(/^they cannot link them together/, async () => {
    expect(screen.getByRole('button', { name: 'Link To Their Match' })).toBeDisabled()
    await onScreen().clickButton('Don’t Link')
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Consultant' }))
    await onScreen().assertText('2 logins marked Consultant')
    await reads('Not Linked', ['asha', 'priya'])
  })
})

test('a login that came back after Resigned is not linked with others, though its checks all pass', async ({ admin }) => {
  await plain('asha', 'bala')
  await sql`update motherduck_account set came_back_on = '2026-12-30' where row_id = 'md-bala'`
  await renderApp(PAGE, admin)
  await reads('To Review', ['asha', 'bala'])
  await tick('md-asha', 'md-bala')
  expect(screen.getByRole('button', { name: 'Link To Their Match' })).toBeDisabled()
})
