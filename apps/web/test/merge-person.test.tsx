// #1952: the rest of Merge Into… on a Person's page, beside its scenario (test/scenarios/merging-people.test.tsx): the
// suggestion to keep the other record, what is refused, Undo, and who is offered it at all. Made-up people.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { MergeInto } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from 'server/src/db'
import { createUserWithRole, grantRole, makePerson } from 'server/test/fixtures'
import { configureDelegated, giveEmployeeCode, inviteGoogleRaw } from 'server/test/identity-fixtures'
import { test, expect, renderApp } from './pg-test'

const LONG = { timeout: 15_000 }
const pageOf = (person: string) => `/featherbase/admin/table/person/row/${encodeURIComponent(person)}`
const merge = (who: TestClient, closed: string, kept: string) => who.post<MergeInto>(`/api/table/Person/${closed}:merge_into`, { into: kept })

async function openDialog(who: TestClient, person: string) {
  await renderApp(pageOf(person), who)
  await userEvent.click(await screen.findByRole('button', { name: 'Record actions' }, LONG))
  await userEvent.click(await screen.findByRole('button', { name: 'Merge Into…' }, LONG))
  return screen.findByRole('dialog', { name: 'Merge Into…' })
}
async function pick(dialog: HTMLElement, other: string) {
  const box = within(dialog).getByRole('combobox', { name: 'The Other Record' })
  await userEvent.clear(box)
  await userEvent.type(box, other)
  await userEvent.click(await within(dialog).findByRole('button', { name: new RegExp(`^${other}\\b`) }, LONG))
}

test('the record with the employee record is suggested instead, and the manager keeps it', async ({ admin }) => {
  await configureDelegated()
  await grantRole(admin, { role: 'Store Keeper', table: [] })
  const withRecord = await makePerson({ full_name: 'Ravi Kumar R', roles: [{ role: 'Store Keeper' }] })
  await giveEmployeeCode(withRecord, 'TN-1001')
  const without = await makePerson({ full_name: 'Kumar Ravi', roles: [{ role: 'Store Keeper' }] })
  await inviteGoogleRaw(without, 'kumar@lakeside.example')
  const dialog = await openDialog(admin, withRecord)
  await pick(dialog, 'Kumar Ravi')
  // As asked, the page's own record would be closed.
  expect(await within(dialog).findByRole('region', { name: 'Close' }, LONG)).toHaveTextContent('Ravi Kumar R')
  expect(within(dialog).getByTestId('merge-suggestion')).toHaveTextContent('The employee record is on Ravi Kumar R. Featherbase suggests keeping that record.')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep Ravi Kumar R Instead' }))
  await waitFor(() => expect(within(dialog).getByRole('region', { name: 'Close' })).toHaveTextContent('Kumar Ravi'), LONG)
  expect(within(dialog).getByRole('region', { name: 'Close' })).toHaveTextContent('Sign-In MethodsGoogle (kumar@lakeside.example), invited')
  expect(within(dialog).getByTestId('merge-moves')).toHaveTextContent('Moves to Ravi Kumar R: Has Role 0 (1 already there) · Sign In Identity 1')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Merge Into Ravi Kumar R' }))
  // Still on the kept record's page, which says what came in.
  await waitFor(() => expect(screen.getByTestId('merge-notice')).toHaveTextContent('Another record was merged into this one. 1 record moved; 1 record it already had stayed.'), LONG)
  expect(await sql`select replaced_by from person where row_id = ${without}`).toEqual([{ replaced_by: withRecord }])
})

test('a record that is switched off says so, and cannot be the one kept', async ({ admin }) => {
  await configureDelegated()
  const off = await makePerson({ full_name: 'Ravi Kumar R', enabled: false })
  await giveEmployeeCode(off, 'TN-1001')
  await makePerson({ full_name: 'Kumar Ravi' })
  const dialog = await openDialog(admin, off)
  await pick(dialog, 'Kumar Ravi')
  expect(await within(dialog).findByRole('region', { name: 'Close' }, LONG)).toHaveTextContent('Switched off')
  expect(within(dialog).getByTestId('merge-notes')).toHaveTextContent('Ravi Kumar R is already switched off.')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep Ravi Kumar R Instead' }))
  expect(await within(dialog).findByTestId('merge-refused', {}, LONG)).toHaveTextContent('Ravi Kumar R is switched off. Switch it on first, or keep the other record.')
  expect(within(dialog).getByRole('button', { name: 'Merge' })).toBeDisabled()
})

test('the dialog closes without merging; what the server refuses is said in it', async ({ admin }) => {
  const one = await makePerson({ full_name: 'Ravi Kumar' })
  const other = await makePerson({ full_name: 'Devi Kumar' })
  const gone = () => waitFor(() => expect(screen.queryByRole('dialog', { name: 'Merge Into…' })).toBeNull())
  const again = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Record actions' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Merge Into…' }))
    return screen.findByRole('dialog', { name: 'Merge Into…' })
  }
  let dialog = await openDialog(admin, one)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await gone()
  dialog = await again()
  fireEvent.keyDown(dialog, { key: 'a' })
  expect(dialog).toBeInTheDocument()
  fireEvent.keyDown(dialog, { key: 'Escape' })
  await gone()
  dialog = await again()
  fireEvent.click(dialog.parentElement!)
  await gone()
  // Picked and compared, then the other record is switched off behind the page: the merge is refused, in the dialog.
  dialog = await again()
  await pick(dialog, 'Devi Kumar')
  const confirm = await within(dialog).findByRole('button', { name: 'Merge Into Devi Kumar' }, LONG)
  await sql`update person set enabled = false where row_id = ${other}`
  await userEvent.click(confirm)
  expect(await within(dialog).findByTestId('merge-error', {}, LONG)).toHaveTextContent('Devi Kumar is switched off')
  expect(await sql`select replaced_by from person where row_id = ${one}`).toEqual([{ replaced_by: null }])
})

test('someone with the right to merge is offered it, and told when a record is not theirs to merge; others are not offered it', async ({ admin, createUser }) => {
  const merger = await createUserWithRole(admin, createUser, { role: 'People Merger', table: 'Person', can_read: true, can_write: true }, { fullName: 'Meena Das' })
  await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'People Merger', operation: 'merge', scope_mode: 'all', column_rule: 'basic' } })
  const clerk = await createUserWithRole(admin, createUser, { role: 'People Clerk', table: 'Person', can_read: true, can_write: true }, { fullName: 'Bala Nair' })
  const one = await makePerson({ full_name: 'Ravi Kumar' })
  await makePerson({ full_name: 'Asha Manager', roles: [{ role: 'System Manager' }] })
  const dialog = await openDialog(merger, one)
  await pick(dialog, 'Asha Manager')
  expect(await within(dialog).findByTestId('merge-preview-error', {}, LONG)).toHaveTextContent("Only a System Manager can merge a System Manager's record.")
  expect(within(dialog).getByRole('button', { name: 'Merge' })).toBeDisabled()
  document.body.innerHTML = ''
  await renderApp(pageOf(one), clerk)
  await userEvent.click(await screen.findByRole('button', { name: 'Record actions' }, LONG))
  await screen.findByRole('link', { name: 'Print' })
  expect(screen.queryByRole('button', { name: 'Merge Into…' })).toBeNull()
})

test('a merged record says where it went, in its Activity too, and Undo puts both back', async ({ admin }) => {
  const kept = await makePerson({ full_name: 'Ravi Kumar R' })
  const closed = await makePerson({ full_name: 'Ravi Kumar', username: 'ravi.k' })
  await merge(admin, closed, kept)
  await renderApp(pageOf(closed), admin)
  const notice = await screen.findByTestId('merge-notice', {}, LONG)
  expect(notice).toHaveTextContent(/^Merged into Ravi Kumar R by Administrator on /)
  // No Merge Into… on a record that is already merged.
  await userEvent.click(await screen.findByRole('button', { name: 'Record actions' }, LONG))
  await screen.findByRole('link', { name: 'Print' })
  expect(screen.queryByRole('button', { name: 'Merge Into…' })).toBeNull()
  expect((await screen.findAllByText(/merged this record into/, {}, LONG)).length).toBeGreaterThan(0)
  await userEvent.click(within(notice).getByRole('button', { name: 'Undo Merge' }))
  await waitFor(() => expect(screen.getByTestId('merge-notice')).toHaveTextContent('The merge was undone. Both records are as they were.'), LONG)
  expect(await sql`select enabled, replaced_by, username from person where row_id = ${closed}`).toEqual([{ enabled: true, replaced_by: null, username: 'ravi.k' }])
})

test('an Undo says what it could not put back, and why it could not be done', async ({ admin }) => {
  const kept = await makePerson({ full_name: 'Ravi Kumar R' })
  const closed = await makePerson({ full_name: 'Ravi Kumar', email: 'ravi@lakeside.example' })
  const third = await makePerson({ full_name: 'Ravi K' })
  await merge(admin, closed, kept)
  await sql`update person set email = 'ravi.r@lakeside.example' where row_id = ${kept}`
  await makePerson({ full_name: 'Kavya Menon', email: 'ravi@lakeside.example' })
  await renderApp(pageOf(closed), admin)
  const undo = await screen.findByRole('button', { name: 'Undo Merge' }, LONG)
  // The kept record has been merged on since: that merge is undone first.
  await merge(admin, kept, third)
  await userEvent.click(undo)
  expect(await screen.findByTestId('merge-undo-error', {}, LONG)).toHaveTextContent('Undo that merge first')
  await admin.post(`/api/table/Person/${kept}:undo_merge`, {})
  await userEvent.click(screen.getByRole('button', { name: 'Undo Merge' }))
  await waitFor(() => expect(screen.getByTestId('merge-notice')).toHaveTextContent('The merge was undone. Not put back: the email address, which another record now has (1).'), LONG)
})
