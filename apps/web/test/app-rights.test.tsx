// #1772: rights inside an app, on the administrator's screens. An app is given at a level; what a level allows is
// one step further in; and one screen says what a person can do in an app, and where each right comes from.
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
  await waitFor(() => expect(screen.getByTestId('access-app-claims')).toHaveTextContent('1 person'), WAIT)
  expect(screen.getByTestId('access-app-claims')).toHaveTextContent('Claimant · Approver · Manager')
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

test('#1772 a level is a grid of ticks this site may change, marked and put back', async ({ admin }) => {
  await install(admin)
  await renderApp('/featherbase/admin/access/app/claims', admin)
  await userEvent.click(await screen.findByRole('button', { name: 'What Each Level Allows' }, WAIT))
  const claimant = await screen.findByTestId('access-level-claimant', {}, WAIT)
  const claim = within(claimant).getByTestId('access-grid-claimant-claims.claim')
  expect(within(claim).getByTestId('access-cell-view')).toHaveValue('own')
  expect(within(claim).getByTestId('access-cell-delete')).toHaveValue('no')
  expect(within(claimant).getByTestId('access-action-submit')).toBeChecked()
  expect(within(claimant).getByTestId('access-action-approve')).not.toBeChecked()
  expect(claim).toHaveTextContent('only an action sets: status, decided_by')

  await userEvent.selectOptions(within(claim).getByTestId('access-cell-delete'), 'own')
  await waitFor(() => expect(within(screen.getByTestId('access-level-claimant')).getByTestId('access-level-changed')).toHaveTextContent('1 changed on this site'), WAIT)
  await userEvent.click(within(screen.getByTestId('access-level-claimant')).getByTestId('access-level-reset'))
  await waitFor(() => expect(within(screen.getByTestId('access-grid-claimant-claims.claim')).getByTestId('access-cell-delete')).toHaveValue('no'), WAIT)
})

test('#1772 one screen says what a person can do in an app and why, and allows one more thing with a reason', async ({ admin, createUser }) => {
  await install(admin)
  const chitra = await createUser({ roles: [], fullName: 'Chitra Rao' })
  await admin.post('/api/app_rights/give', { person: chitra.user, app: 'claims', level: 'approver' })

  await renderApp(`/featherbase/admin/access/person/${chitra.user}?app=claims`, admin)
  const panel = await screen.findByTestId('access-why-panel', {}, WAIT)
  const lineFor = (what: string) => within(panel).getAllByTestId('access-why-line').find((line) => line.textContent?.startsWith(what))
  await waitFor(() => expect(lineFor('Approve')).toHaveTextContent('The level Approver, as the app says'), WAIT)
  expect(lineFor('View Claim records')).toHaveTextContent('All')
  expect(lineFor('Mark As Paid')).toBeUndefined()
  expect(within(panel).getByTestId('access-why-cannot')).toHaveTextContent('Mark As Paid')

  // No reason, no exception.
  await userEvent.selectOptions(within(panel).getByTestId('access-extra-thing'), 'action|pay|use|all')
  expect(within(panel).getByTestId('access-extra-add')).toBeDisabled()
  await userEvent.type(within(panel).getByTestId('access-extra-reason'), 'Covers payments this month')
  await userEvent.click(within(panel).getByTestId('access-extra-add'))
  await waitFor(() => expect(lineFor('Mark As Paid')).toHaveTextContent(/Also allowed by Administrator on .*: Covers payments this month/), WAIT)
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
