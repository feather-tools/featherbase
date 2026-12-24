// #1799: a choice on a real form in the Admin opens the kit's own list. dropdown.test.tsx has its finer points.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { test, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'core-forms')
const CITIES = ['Alappuzha', 'Kannur', 'Kochi', 'Kollam', 'Kottayam', 'Munnar', 'Palakkad', 'Thrissur', 'Varkala', 'Wayanad']

/** The form of one saved row whose field "place" is a choice, holding `value`. */
async function theField(admin: TestClient, choices: string[], value: string) {
  await admin.post('/api/table_def', {
    name: 'Dropdown Stop', module: 'Core', id_pattern: 'prompt', columns: [{ column_name: 'place', label: 'Place', column_type: 'Choice', choices: choices.join('\n') }], permissions: [],
  })
  await admin.post('/api/save_row', { table: 'Dropdown Stop', row: { row_id: 'S-1', place: value } })
  await renderApp('/featherbase/admin/table/dropdown-stop/row/S-1', admin as Parameters<typeof renderApp>[1])
  await waitFor(() => expect(field()).toHaveValue(value), { timeout: 15_000 })
}
const field = () => screen.getByRole('combobox', { name: 'Place' })
const list = () => screen.getByRole('listbox', { name: 'Place' })
const open = () => userEvent.click(field())

scenario('Find a choice in a long list', async ({ admin }, step) => {
  await step('a field with ten cities to choose from, holding "Kochi"', () => theField(admin, CITIES, 'Kochi'))
  await step('the user opens it, types "mun" and presses Enter', async () => {
    await open()
    await userEvent.keyboard('mun{Enter}')
  })
  await step('the field holds "Munnar"', () => expect(field()).toHaveValue('Munnar'))
}, 60_000)

scenario('A short list needs no search', async ({ admin }, step) => {
  await step('a field with the choices "Open" and "Done", holding "Open"', () => theField(admin, ['Open', 'Done'], 'Open'))
  await step('the user opens it', open)
  await step('"Open" is marked as the current choice, and there is no search', () => {
    expect(within(list()).getByRole('option', { selected: true })).toHaveTextContent('Open')
    expect(within(list().parentElement!).queryByRole('searchbox')).toBeNull()
  })
}, 60_000)

scenario('Leave the list without picking', async ({ admin }, step) => {
  await step('a field holding "Kochi" whose list is open', async () => {
    await theField(admin, CITIES, 'Kochi')
    await open()
    expect(list()).toBeInTheDocument()
  })
  await step('the user presses Escape', () => userEvent.keyboard('{ArrowDown}{Escape}'))
  await step('the list closes and the field still holds "Kochi"', () => {
    expect(screen.queryByRole('listbox', { name: 'Place' })).toBeNull()
    expect(field()).toHaveValue('Kochi')
  })
}, 60_000)
