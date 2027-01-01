// merging-people (#1952) on screen: the Person page's Merge Into…, in the real Admin against the real server. What a
// merge moves and refuses runs on the server (apps/server/test/scenarios/merging-people.test.ts). Made-up people.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from 'server/src/db'
import { grantRole, makePerson } from 'server/test/fixtures'
import { configureDelegated, giveEmployeeCode } from 'server/test/identity-fixtures'
import { scenarioFor } from 'server/test/scenario'
import { expect, renderApp, test } from '../pg-test'

const scenario = scenarioFor(test, 'merging-people')
const LONG = { timeout: 15_000 }
const pageOf = (person: string) => `/featherbase/admin/table/person/row/${encodeURIComponent(person)}`
const hrLogin = (person: string, name: string) =>
  sql`insert into sign_in_identity ${sql({ id: `uid_${name}`, person_id: person, method: 'stylehr', subject: `record-${name}`, sign_in_name: name, linked_by: 'test' })}`

/** Opens a person's page and asks to merge it, picking the other record by name. */
async function askToMerge(who: TestClient, person: string, other: string) {
  await renderApp(pageOf(person), who)
  await userEvent.click(await screen.findByRole('button', { name: 'Record actions' }, LONG))
  await userEvent.click(await screen.findByRole('button', { name: 'Merge Into…' }, LONG))
  const dialog = await screen.findByRole('dialog', { name: 'Merge Into…' })
  await userEvent.type(within(dialog).getByRole('combobox', { name: 'The Other Record' }), other)
  await userEvent.click(await within(dialog).findByRole('button', { name: new RegExp(`^${other}\\b`) }, LONG))
  return dialog
}

scenario('Both records side by side, with the one to keep suggested', async ({ admin }, step) => {
  let kept!: string, closed!: string, dialog!: HTMLElement
  await step('Ravi Kumar R, who has the email "ravi@lakeside.example", the employee code TN-1001 and the role Store Keeper', async () => {
    await configureDelegated()
    await grantRole(admin, { role: 'Store Keeper', table: [] })
    kept = await makePerson({ full_name: 'Ravi Kumar R', email: 'ravi@lakeside.example', roles: [{ role: 'Store Keeper' }] })
    await giveEmployeeCode(kept, 'TN-1001')
  })
  await step('Ravi Kumar, who signs in with the HR login "ravi_k" and has no employee code', async () => {
    closed = await makePerson({ full_name: 'Ravi Kumar' })
    await hrLogin(closed, 'ravi_k')
  })
  await step('a System Manager asks to merge Ravi Kumar into another record and picks Ravi Kumar R', async () => {
    dialog = await askToMerge(admin, closed, 'Ravi Kumar R')
  })
  await step('they see both records side by side, with the email, the HR login, the employee code and the role each one has', async () => {
    const keep = await within(dialog).findByRole('region', { name: 'Keep' }, LONG)
    const close = within(dialog).getByRole('region', { name: 'Close' })
    expect(within(keep).getByRole('link', { name: /Ravi Kumar R/ })).toHaveAttribute('href', expect.stringContaining(encodeURIComponent(kept)))
    expect(keep).toHaveTextContent('Emailravi@lakeside.example')
    expect(keep).toHaveTextContent('Employee RecordsTN-1001')
    expect(keep).toHaveTextContent('RolesStore Keeper')
    expect(keep).toHaveTextContent('Sign-In MethodsNone')
    expect(close).toHaveTextContent('Sign-In MethodsStyleHR (ravi_k)')
    expect(close).toHaveTextContent('EmailNone')
    expect(close).toHaveTextContent('Employee RecordsNone')
    expect(close).toHaveTextContent('Last Sign-InNever')
  })
  await step('keeping Ravi Kumar R is suggested, because that record has the employee record', () =>
    expect(within(dialog).getByTestId('merge-suggestion')).toHaveTextContent('Suggested: keep Ravi Kumar R. The employee record is on it.'))
  await step('they confirm', () => userEvent.click(within(dialog).getByRole('button', { name: 'Merge Into Ravi Kumar R' })))
  await step("Ravi Kumar's page says it was merged into Ravi Kumar R, and the name opens that record", async () => {
    const notice = await screen.findByTestId('merge-notice', {}, LONG)
    await waitFor(() => expect(notice).toHaveTextContent(/^Merged into Ravi Kumar R.* by Administrator on .*1 record moved\./))
    expect(within(notice).getByRole('link', { name: /Ravi Kumar R/ })).toHaveAttribute('href', expect.stringContaining(encodeURIComponent(kept)))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Merge Into…' })).toBeNull())
    expect(await sql`select replaced_by, enabled from person where row_id = ${closed}`).toEqual([{ replaced_by: kept, enabled: false }])
  })
}, 60_000)
