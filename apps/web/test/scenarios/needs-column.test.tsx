// core-forms: a field that needs another field waits, greyed out, until that
// one is filled (openspec change needs-column). Rendered in jsdom against the
// real in-process server; made-up data: a task whose assignee needs the project.
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe } from 'vitest'
import { tableHref } from 'shared'
import { makePerson } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

configure({ asyncUtilTimeout: 10_000 })

type Client = Parameters<typeof renderApp>[1]
const scenario = scenarioFor(test, 'core-forms')
const TASK = 'Wait Task'
const box = (name: string) => document.querySelector<HTMLInputElement>(`[data-field=${name}]`) as HTMLInputElement

async function tasks(admin: Client) {
  await admin.post('/api/table_def', { name: TASK, columns: [
    { column_name: 'title', label: 'Title', column_type: 'Data' },
    // A choice, which the form can empty: a link box emptied in the form keeps its link (only a grid cell's
    // removes it), so the server's own scenarios cover emptying a linked project.
    { column_name: 'project', label: 'Project', column_type: 'Choice', choices: 'Garden\nKitchen' },
    { column_name: 'assignee', label: 'Assignee', column_type: 'Reference', reference_table: 'Person', needs_column: 'project' },
  ] })
  await makePerson({ full_name: 'Asha Wait', email: 'asha.wait@example.test' })
}

// The picker searches a moment after typing, so the typing is repeated until the row is offered.
async function pick(field: string, typed: string, option: string) {
  await waitFor(async () => {
    fireEvent.focus(box(field))
    fireEvent.change(box(field), { target: { value: `${typed} ` } })
    fireEvent.change(box(field), { target: { value: typed } })
    const options = await screen.findByTestId(`link-options-${field}`)
    await waitFor(() => expect(options).toHaveTextContent(option), { timeout: 600 })
  }, { timeout: 8000 })
  const options = screen.getByTestId(`link-options-${field}`)
  fireEvent.mouseDown(within(options).getAllByTestId('link-option').find((o) => o.textContent?.includes(option))!)
}

describe('core-forms: a field waits for the field it needs', () => {
  scenario('The assignee waits for a project', async ({ admin }, step) => {
    await step('a new task, whose assignee needs the project', async () => {
      await tasks(admin)
      await renderApp(`${tableHref(TASK)}/new`, admin)
      await screen.findByTestId('form-view', {}, { timeout: 8000 })
    })
    await step('the assignee is greyed out', () => {
      expect(box('assignee')).toBeDisabled()
      expect(screen.getByTestId('waits-assignee')).toHaveTextContent('Pick a project first')
    })
    await step('the user picks the project Garden', () => { fireEvent.change(box('project'), { target: { value: 'Garden' } }) })
    await step('the assignee can be filled', async () => {
      await waitFor(() => expect(box('assignee')).toBeEnabled())
      expect(screen.queryByTestId('waits-assignee')).toBeNull()
    })
    await step('the user picks Asha as the assignee and empties the project', async () => {
      await pick('assignee', 'Asha', 'Asha Wait')
      // #1810: a picked person's box keeps the picker's words, name then email.
      await waitFor(() => expect(box('assignee').value).toMatch(/^Asha Wait\b/))
      fireEvent.change(box('project'), { target: { value: '' } })
    })
    await step('the assignee is empty and greyed out', async () => {
      await waitFor(() => expect(box('assignee')).toBeDisabled())
      expect(box('assignee')).toHaveValue('')
    })
  })
})
