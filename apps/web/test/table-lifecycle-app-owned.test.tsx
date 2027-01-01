import { tableSlug } from 'shared'
import { resolve } from 'node:path'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach } from 'vitest'
import { discoverPackages } from 'server/src/runtime-packages'
import { saveDoc } from 'server/src/document'
import { sql } from 'server/src/db'
import { test, expect, renderApp } from './pg-test'
import { clearSession } from '../src/lib/api'

const TABLE = 'actionproof.work'
const TABLE_PATH = encodeURIComponent(TABLE)

beforeEach(clearSession)

async function installActionProof(admin: { post: (path: string, body: unknown) => Promise<unknown> }) {
  await discoverPackages([resolve('../..', 'test-apps/action-proof')])
  await admin.post('/api/install_app', { name: 'actionproof' })
}

test('generic form deletes a fresh app-owned row using the revision it loaded, and the row is kept', async ({ admin }) => {
  await installActionProof(admin)
  const row = await saveDoc(TABLE, { row_id: 'fresh-delete', title: 'Remove 37 crates' }, 'Administrator', 'insert')
  const rowId = String(row.row_id)

  await renderApp(`/featherbase/admin/table/${encodeURIComponent(tableSlug(decodeURIComponent(TABLE_PATH)))}/row/${rowId}`, admin)
  expect(await screen.findByDisplayValue('Remove 37 crates')).toBeInTheDocument()

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Record actions' }))
  // #1966: Delete asks nothing, and the row is kept, deleted.
  await user.click(screen.getByTestId('form-delete'))
  expect(screen.queryByTestId('delete-row-dialog')).not.toBeInTheDocument()

  expect(await screen.findByTestId('list-view')).toBeInTheDocument()
  expect(await screen.findByTestId('deleted-notice')).toHaveTextContent(/^“Remove 37 crates” deleted$/)
  expect(await sql`select row_id, retired_at is not null as deleted from actionproof.work where row_id = ${rowId}`).toEqual([{ row_id: rowId, deleted: true }])
})

test('generic form says a stale app-owned delete was refused, and the newer row stays in use', async ({ admin }) => {
  await installActionProof(admin)
  const created = await saveDoc(TABLE, { row_id: 'stale-delete', title: 'Original 19 crates' }, 'Administrator', 'insert')
  const rowId = String(created.row_id)
  const loadedRevision = new Date('2000-01-01T00:00:00.000Z')
  await sql`update actionproof.work set updated_at = ${loadedRevision} where row_id = ${rowId}`

  await renderApp(`/featherbase/admin/table/${encodeURIComponent(tableSlug(decodeURIComponent(TABLE_PATH)))}/row/${rowId}`, admin)
  expect(await screen.findByDisplayValue('Original 19 crates')).toBeInTheDocument()

  const newer = await saveDoc(TABLE, {
    row_id: rowId,
    updated_at: loadedRevision,
    title: 'Newer 83 crates',
  }, 'Administrator')
  const newerRevision = newer.updated_at as Date
  expect(newerRevision).toBeInstanceOf(Date)
  expect(newerRevision.getTime()).toBeGreaterThan(loadedRevision.getTime())

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Record actions' }))
  // #1966: nothing is asked first, so the refusal is said in the form's banner, and the person stays on the form.
  await user.click(screen.getByTestId('form-delete'))

  await waitFor(() => expect(screen.getByTestId('form-banner')).toHaveTextContent('has been modified after you loaded it'))
  expect(screen.getByTestId('form-view')).toBeInTheDocument()
  expect(screen.queryByTestId('deleted-notice')).not.toBeInTheDocument()
  expect(await sql`select row_id, title, updated_at, retired_at from actionproof.work where row_id = ${rowId}`).toEqual([
    { row_id: 'stale-delete', title: 'Newer 83 crates', updated_at: newerRevision, retired_at: null },
  ])
})
