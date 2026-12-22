// admin-settings' scenarios (#1623): the Admin sidebar lists places to go, and its tools sit on one Settings page,
// opened from Settings at the sidebar's foot. Rendered in jsdom against the real in-process server; names are made up.
import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe } from 'vitest'
import { requestAccess } from 'server/src/waiting-for-access'
import { grantRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

configure({ asyncUtilTimeout: 10_000 })
const scenario = scenarioFor(test, 'admin-settings')
type Client = Parameters<typeof renderApp>[1]
type CreateUser = (o: { email?: string; roles?: string[] }) => Promise<Client>

async function waitingPerson(name: string, email: string) {
  const { saveDoc } = await import('server/src/document')
  const id = String((await saveDoc('Person', { full_name: name, email, enabled: true }, 'Administrator', 'insert')).row_id)
  await requestAccess(id, 'featherbase')
}
const sidebar = () => within(screen.getByTestId('admin-sidebar'))
/** The tools Settings offers, by their names. */
const tools = () => [...screen.getByTestId('settings-page').querySelectorAll('li > span > a')].map((a) => a.textContent)

describe('admin-settings', () => {
  scenario('A System Manager finds the tools on Settings', async ({ admin }, step) => {
    await step('a System Manager while two people wait for access', async () => {
      await waitingPerson('Waiting Person', 'waiting.person@staff.example.com')
      await waitingPerson('Second Person', 'second.person@staff.example.com')
    })
    await step('the user looks at the Admin sidebar', async () => {
      await renderApp('/featherbase/admin', admin)
      await screen.findByTestId('settings-link')
    })
    await step('it lists All Tables and Settings, and not New Table, Import Data or Access Tokens', () => {
      expect(sidebar().getByTestId('all-tables-link')).toBeInTheDocument()
      expect(sidebar().getByTestId('settings-link')).toHaveTextContent('Settings')
      for (const id of ['new-table-link', 'import-data-link', 'access-tokens-link']) expect(sidebar().queryByTestId(id)).toBeNull()
    })
    await step('Settings shows 2', () => waitFor(() => expect(sidebar().getByTestId('settings-waiting-count')).toHaveTextContent('2')))
    await step('the user opens Settings', async () => {
      await userEvent.click(sidebar().getByTestId('settings-link'))
      await screen.findByTestId('settings-page')
    })
    await step('it offers New Table, Import Data, Past Imports, Glossary, Access Tokens, Waiting For Access, Apps, Jobs and Instance Health', () => {
      for (const tool of ['New Table', 'Import Data', 'Past Imports', 'Glossary', 'Access Tokens', 'Waiting For Access', 'Apps', 'Jobs', 'Instance Health'])
        expect(tools()).toContain(tool)
    })
  })

  scenario('Someone who is not a System Manager', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('a person who can use the Admin but is not a System Manager', async () => {
      await admin.post('/api/table_def', { name: 'Shelf Note', columns: [{ column_name: 'title', label: 'Title', column_type: 'Data', in_list_view: true }] })
      await grantRole(admin, { role: 'Shelf Reader', table: 'Shelf Note', can_read: true })
      user = await (createUser as CreateUser)({ email: 'shelf.reader@example.com', roles: ['Shelf Reader'] })
    })
    await step('the user opens Settings', async () => {
      await renderApp('/featherbase/admin/settings', user)
      await screen.findByTestId('settings-page')
    })
    await step('it offers Glossary and Access Tokens only', () => expect(tools().sort()).toEqual(['Access Tokens', 'Glossary']))
  })
})
