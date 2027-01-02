// #1772: one way to give access, on the administrator's screens. An app is given, to a person or a role, at a level;
// a level is a set of jobs, and a job opened shows its grid; the Admin is an app with jobs and no levels; one screen
// says which jobs a person holds in an app and where each comes from. A closed Admin page names the job that opens it.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resolve } from 'node:path'
import { discoverPackages } from 'server/src/runtime-packages'
import { test, expect, renderApp } from './pg-test'

type Admin = Parameters<typeof renderApp>[1]
const WAIT = { timeout: 10_000 }

async function install(admin: Admin) {
  expect(await discoverPackages([resolve('../..', 'test-apps/claims'), resolve('../..', 'test-apps/lending')])).toEqual([])
  await admin.post('/api/install_app', { name: 'claims' })
  await admin.post('/api/install_app', { name: 'lending' })
}

test('#1772 the list of apps says who has each, and an app shows its people at their levels', async ({ admin, createUser }) => {
  await install(admin)
  const asha = await createUser({ roles: [], fullName: 'Asha Menon' })
  await admin.post('/api/app_rights/give', { person: asha.user, app: 'claims', level: 'claimant' })

  await renderApp('/featherbase/admin/access', admin)
  await waitFor(() => expect(screen.getByTestId('access-app-claims')).toHaveTextContent('Given to 1'), WAIT)
  expect(screen.getByTestId('access-app-claims')).toHaveTextContent('Levels: Claimant · Approver · Manager')
  // The Admin is an app in the same list, with jobs and no levels.
  expect(screen.getByTestId('access-app-admin')).toHaveTextContent('Jobs: Link MotherDuck Accounts · Watch Health And Jobs')
  expect(screen.getByTestId('access-app-lending')).toHaveTextContent('One level: everything in the app')

  await userEvent.click(within(screen.getByTestId('access-app-claims')).getByRole('link', { name: 'Claims' }))
  const line = await screen.findByTestId('access-person-line', {}, WAIT)
  // The person is a link to their record, and their level is one choice.
  expect(within(line).getByRole('link', { name: /Asha Menon/ })).toBeInTheDocument()
  expect(within(line).getByTestId('access-level')).toHaveValue('claimant')

  await userEvent.selectOptions(within(line).getByTestId('access-level'), 'approver')
  await waitFor(async () => expect((await admin.get<{ held: { level: string } }>(`/api/app_rights/why/${asha.user}/claims`)).held.level).toBe('approver'), WAIT)
  await userEvent.click(within(screen.getByTestId('access-person-line')).getByTestId('access-take'))
  await waitFor(() => expect(screen.queryByTestId('access-person-line')).not.toBeInTheDocument(), WAIT)
})

test('#1772 an app is given to everyone with a role, and the role is a link', async ({ admin }) => {
  await install(admin)
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Store Team' } })
  await renderApp('/featherbase/admin/access/app/claims', admin)
  await userEvent.click(await screen.findByRole('button', { name: 'Everyone With A Role' }, WAIT))
  await waitFor(() => expect(within(screen.getByTestId('access-give-role')).getByRole('option', { name: 'Store Team' })).toBeInTheDocument(), WAIT)
  expect(within(screen.getByTestId('access-give-role')).queryByRole('option', { name: 'System Manager' })).not.toBeInTheDocument()
  await userEvent.selectOptions(screen.getByTestId('access-give-role'), 'Store Team')
  await userEvent.selectOptions(screen.getByTestId('access-give-level'), 'approver')
  await userEvent.click(screen.getByTestId('access-give-button'))
  const line = await screen.findByTestId('access-person-line', {}, WAIT)
  expect(line).toHaveTextContent('Everyone with the role')
  expect(within(line).getByRole('link', { name: /Store Team/ })).toBeInTheDocument()
  expect(within(line).getByTestId('access-level')).toHaveValue('approver')
})

test('#1772 a level is a set of jobs this site may change, and a job opens as a grid', async ({ admin }) => {
  await install(admin)
  await renderApp('/featherbase/admin/access/app/claims', admin)
  await userEvent.click(await screen.findByRole('button', { name: 'Levels And Jobs' }, WAIT))
  const file = await screen.findByTestId('access-duty-file_claims', {}, WAIT)
  const pay = screen.getByTestId('access-duty-pay_claims')
  expect(within(file).getByTestId('access-level-duty-claimant')).toBeChecked()
  expect(within(pay).getByTestId('access-level-duty-claimant')).not.toBeChecked()
  expect(within(pay).getByTestId('access-level-duty-approver')).not.toBeChecked()
  expect(within(pay).getByTestId('access-level-duty-manager')).toBeChecked()
  // Every Table's own jobs are there without the app writing them.
  expect(screen.getByTestId('access-duty-view:claims.claim')).toHaveTextContent('View Claim Records')

  // The grid is what you see when you open a job.
  await userEvent.click(within(file).getByTestId('access-duty-open'))
  const opened = await screen.findByTestId('access-duty-opened-file_claims', {}, WAIT)
  const claim = within(opened).getAllByRole('row').find((row) => row.textContent?.startsWith('Claim'))!
  expect(within(claim).getByTestId('access-duty-cell-view')).toHaveTextContent('Their Own')
  expect(within(claim).getByTestId('access-duty-cell-add')).toHaveTextContent('Yes')
  expect(within(claim).getByTestId('access-duty-cell-delete')).toHaveTextContent('No')
  expect(claim).toHaveTextContent('only an action sets: status, decided_by')
  expect(opened).toHaveTextContent('Actions: Submit')
  // A job names its pages and the reads behind them; what no job names is said to be open to everyone with the app.
  expect(opened).toHaveTextContent('Pages: My Claims')
  expect(within(opened).getByTestId('access-duty-reads')).toHaveTextContent('Reads: my_claims')
  expect(screen.getByTestId('access-open-to-all')).toHaveTextContent('Open to everyone who has Claims, because no job names them. Pages: Categories. Reads: categories.')

  await userEvent.click(within(pay).getByTestId('access-level-duty-approver'))
  await waitFor(() => expect(within(screen.getByTestId('access-level-approver')).getByTestId('access-level-reset')).toHaveTextContent('Put Back (1)'), WAIT)
  expect(within(screen.getByTestId('access-duty-pay_claims')).getByTestId('access-level-duty-approver')).toBeChecked()
  await userEvent.click(within(screen.getByTestId('access-level-approver')).getByTestId('access-level-reset'))
  await waitFor(() => expect(within(screen.getByTestId('access-duty-pay_claims')).getByTestId('access-level-duty-approver')).not.toBeChecked(), WAIT)
})

test('#1772 the Admin is given job by job, and a job opened shows its page and the one column it sets', async ({ admin, createUser }) => {
  const asha = await createUser({ roles: [], fullName: 'Asha Menon' })
  await admin.post('/api/app_rights/allow', { person: asha.user, app: 'admin', duty: 'link_motherduck_accounts' })
  await renderApp('/featherbase/admin/access/app/admin', admin)
  const line = await screen.findByTestId('access-person-line', {}, WAIT)
  expect(within(line).getByRole('link', { name: /Asha Menon/ })).toBeInTheDocument()
  expect(within(line).getByTestId('access-holder-duty')).toHaveTextContent('Link MotherDuck Accounts')
  expect(screen.queryByTestId('access-give-level')).not.toBeInTheDocument()
  expect(within(screen.getByTestId('access-give-duty')).getByRole('option', { name: 'Watch Health And Jobs' })).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Jobs' }))
  await userEvent.click(within(await screen.findByTestId('access-duty-link_motherduck_accounts', {}, WAIT)).getByTestId('access-duty-open'))
  const opened = await screen.findByTestId('access-duty-opened-link_motherduck_accounts', {}, WAIT)
  expect(opened).toHaveTextContent('Pages: Link MotherDuck Accounts to People')
  expect(opened).toHaveTextContent('sets only: person, outside_kind')
})

test('#1772 a closed Admin page names the job that opens it, and the job opens it', async ({ admin, createUser }) => {
  const asha = await createUser({ roles: [], fullName: 'Asha Menon' })
  await admin.post('/api/app_rights/allow', { person: asha.user, app: 'admin', duty: 'link_motherduck_accounts' })
  await renderApp('/featherbase/admin/instance-health', asha)
  const refused = await screen.findByTestId('needs-duty', {}, WAIT)
  expect(refused).toHaveTextContent("You Can't Open Instance Health")
  expect(refused).toHaveTextContent('This needs the job Watch Health And Jobs in the Admin. A System Manager can give it.')
  expect(screen.queryByRole('button', { name: /Ask/ })).not.toBeInTheDocument()
})

test('#1772 someone who holds one Admin job opens its page and is offered no other management page', async ({ admin, createUser }) => {
  const asha = await createUser({ roles: [], fullName: 'Asha Menon' })
  await admin.post('/api/app_rights/allow', { person: asha.user, app: 'admin', duty: 'link_motherduck_accounts' })
  await renderApp('/featherbase/admin/settings', asha)
  await screen.findByTestId('link-motherduck-link', {}, WAIT)
  for (const closed of ['jobs-link', 'instance-health-link', 'apps-link', 'apps-and-access-link', 'waiting-for-access-link', 'new-table-link'])
    expect(screen.queryByTestId(closed)).not.toBeInTheDocument()
  await userEvent.click(screen.getByTestId('link-motherduck-link'))
  await screen.findByTestId('link-motherduck-accounts', {}, WAIT)
  expect(screen.queryByTestId('needs-duty')).not.toBeInTheDocument()
})

test('#1772 one screen says which jobs a person holds in an app and why, and allows one more job with a reason', async ({ admin, createUser }) => {
  await install(admin)
  const chitra = await createUser({ roles: [], fullName: 'Chitra Rao' })
  await admin.post('/api/app_rights/give', { person: chitra.user, app: 'claims', level: 'approver' })

  await renderApp(`/featherbase/admin/access/person/${chitra.user}?app=claims`, admin)
  const panel = await screen.findByTestId('access-why-panel', {}, WAIT)
  const dutyFor = (what: string) => within(panel).queryAllByTestId('access-why-duty').find((line) => line.textContent?.startsWith(what))
  const lineFor = (what: string) => within(panel).queryAllByTestId('access-why-line').find((line) => line.textContent?.startsWith(what))
  await waitFor(() => expect(dutyFor('Decide Claims')).toHaveTextContent('The level Approver, given to them'), WAIT)
  expect(lineFor('Approve')).toHaveTextContent('Decide Claims')
  expect(lineFor('View Claim records')).toHaveTextContent('All')
  expect(lineFor('Mark As Paid')).toBeUndefined()
  expect(within(panel).getByTestId('access-why-cannot')).toHaveTextContent('Mark As Paid')

  // No reason, no extra job.
  await userEvent.selectOptions(within(panel).getByTestId('access-extra-thing'), 'pay_claims')
  expect(within(panel).getByTestId('access-extra-add')).toBeDisabled()
  await userEvent.type(within(panel).getByTestId('access-extra-reason'), 'Covers payments this month')
  await userEvent.click(within(panel).getByTestId('access-extra-add'))
  await waitFor(() => expect(dutyFor('Pay Claims')).toHaveTextContent(/One more job, given to them by Administrator on .*: Covers payments this month/), WAIT)
  expect(lineFor('Mark As Paid')).toHaveTextContent('Pay Claims')
  expect(within(panel).getByTestId('access-extra')).toHaveTextContent('because: Covers payments this month')

  await userEvent.click(within(panel).getByTestId('access-extra-remove'))
  await waitFor(() => expect(lineFor('Mark As Paid')).toBeUndefined(), WAIT)
  // The app that declares nothing is one choice: has it, or doesn't.
  const lending = screen.getByTestId('access-person-app-lending')
  expect(within(lending).getByTestId('access-person-level')).toHaveValue('')
  await userEvent.selectOptions(within(lending).getByTestId('access-person-level'), 'Has it')
  await waitFor(async () => expect((await admin.get<{ has_app: boolean }>(`/api/app_rights/why/${chitra.user}/lending`)).has_app).toBe(true), WAIT)
})

test('#1772 someone who is not a System Manager is not shown the screens', async ({ admin, createUser }) => {
  await install(admin)
  const asha = await createUser({ roles: [], fullName: 'Asha Menon' })
  await admin.post('/api/app_rights/give', { person: asha.user, app: 'claims', level: 'claimant' })
  await renderApp('/featherbase/admin/access/app/claims', asha)
  await waitFor(() => expect(screen.queryByTestId('access-app')).not.toBeInTheDocument(), WAIT)
  expect(screen.queryByTestId('access-give')).not.toBeInTheDocument()
})
