// #1942: every screen that shows a record's history says that a MotherDuck account was linked or unlinked, in the same
// words, with the account as a link: the record's Activity, the comments and history panel, and the change's own record.
// why raw: each line is read whole, with who, when and the link in it, which the Session has no word for.
process.env.TZ = 'Asia/Kolkata'

import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { rowHref } from 'shared'
import { saveDoc } from 'server/src/document'
import { sql } from 'server/src/db'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from './pg-test'

const scenario = scenarioFor(test, 'motherduck-accounts')
const LONG = { timeout: 15_000 }
const ACCOUNT = 'MotherDuck Account'
const toTheAccount = rowHref(ACCOUNT, 'md-kavya')

async function linkedThenUnlinked(): Promise<string> {
  const kavya = String((await saveDoc('Person', { full_name: 'Kavya Menon', enabled: true }, 'Administrator', 'insert')).row_id)
  let { updated_at } = await saveDoc(ACCOUNT, { row_id: 'md-kavya' }, 'Administrator', 'insert', { managedValues: { username: 'kavya_reports', account_status: 'Active' } })
  for (const person of [kavya, null]) ({ updated_at } = await saveDoc(ACCOUNT, { row_id: 'md-kavya', updated_at, person }, 'Administrator'))
  return kavya
}

const SAYS = ['linked', 'unlinked'].map((did) => `Administrator ${did} MotherDuck account kavya_reports`)
/** The account named in each line, as a link to it. */
const opensTheAccount = async (lines: HTMLElement[]) => {
  for (const line of lines) expect(await within(line).findByRole('link', { name: 'kavya_reports' })).toHaveAttribute('href', toTheAccount)
}

scenario('Reading it on the person\'s page', async ({ admin }, step) => {
  let kavya!: string, lines!: HTMLElement[]
  await step(/^"kavya_reports" was linked/, async () => { kavya = await linkedThenUnlinked() })
  await step(/^a System Manager opens/, async () => {
    await renderApp(rowHref('Person', kavya), admin)
    // The newest few, beside the form.
    const glance = await screen.findByTestId('activity-glance', {}, LONG)
    const newest = await within(glance).findAllByTestId('activity-version', {}, LONG)
    expect(newest.map((line) => line.textContent)).toEqual([...SAYS].reverse().map((words) => expect.stringContaining(words)))
    await opensTheAccount(newest)
    await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }))
    const timeline = await screen.findByTestId('activity-timeline', {}, LONG)
    lines = (await within(timeline).findAllByTestId('activity-version', {}, LONG)).filter((line) => line.textContent!.includes('MotherDuck'))
  })
  await step(/^it says "linked MotherDuck account/, () => {
    // Newest first, and one after another by the same person name them once.
    expect(lines.map((line) => line.textContent)).toEqual([
      expect.stringMatching(/Administrator unlinked MotherDuck account kavya_reports\s*\d?\d:\d\d/),
      expect.stringMatching(/^\W*linked MotherDuck account kavya_reports\s*\d?\d:\d\d/)])
  })
  await step(/^the account's name opens the account$/, () => opensTheAccount(lines))
})

test('the change\'s own record says it in the same words', async ({ admin }) => {
  const kavya = await linkedThenUnlinked()
  const kept = await sql`select row_id from version where ref_table = 'Person' and ref_name = ${kavya} and data ? 'motherduck_account' order by created_at`
  expect(kept).toHaveLength(2)
  for (const [i, { row_id }] of kept.entries()) {
    const shown = await renderApp(rowHref('Version', String(row_id)), admin)
    const words = await screen.findByTestId('change-beside', {}, LONG)
    await waitFor(() => expect(words).toHaveTextContent(SAYS[i]!))
    await opensTheAccount([words])
    shown.unmount()
  }
})

test('the change\'s own record never shows an account\'s id in place of its name, nor a link that would be refused', async ({ admin }) => {
  const kavya = await linkedThenUnlinked()
  const [{ row_id }] = await sql`select row_id from version where ref_table = 'Person' and ref_name = ${kavya} and data ? 'motherduck_account' order by created_at limit 1` as unknown as [{ row_id: string }]
  await sql`delete from motherduck_account where row_id = 'md-kavya'`
  await renderApp(rowHref('Version', row_id), admin)
  const words = await screen.findByTestId('change-beside', {}, LONG)
  await waitFor(() => expect(words).toHaveTextContent('Administrator linked a MotherDuck account'))
  expect(words).not.toHaveTextContent('md-kavya')
  expect(within(words).queryByRole('link', { name: /md-kavya|account/i })).toBeNull()
})
