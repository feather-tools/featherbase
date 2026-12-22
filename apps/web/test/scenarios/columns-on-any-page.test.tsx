// #1670: the platform's field for any column on a package's page (test-apps/visits, ./visits-page): naming the Table
// and the column is enough, and each kind of column gets the Admin's control. What the page saves is read back in the
// real Admin form. Against the in-process server, as a person with the app's role.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { tableSlug } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { test, renderApp } from '../pg-test'
import { pickedFile, useNodeMultipart } from '../node-multipart'
import { LONG, onThePage, theApp } from './visits-page'

const scenario = scenarioFor(test, 'core-forms')

const box = (label: string) => screen.findByRole(label === 'Done' ? 'checkbox' : label === 'Kind' ? 'combobox' : 'textbox', { name: label }, LONG)

async function saved() {
  fireEvent.click(screen.getByTestId('visit-save'))
  await waitFor(() => expect(screen.getByTestId('visit-said')).toHaveTextContent('Saved'), LONG)
}

async function inTheAdmin(as: TestClient) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug('visits.visit')}/row/VIS-1`, as as Parameters<typeof renderApp>[1])
  await waitFor(() => expect(document.querySelector('[data-field=visit_date]')).toBeInTheDocument(), LONG)
}

scenario('A visit\'s date, kind and whether it\'s done are set on the app\'s page', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the app "visits" with the visit "VIS-1"', () => theApp(admin))
  await step('a visit planner on the app\'s page for the visit "VIS-1"', async () => {
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner'] })
    await onThePage(planner)
  })
  await step('the visit planner sets the date to "2026-12-24", the kind to "Inspection" and ticks done', async () => {
    fireEvent.change(await box('Date'), { target: { value: '2026-12-24' } })
    fireEvent.change(await box('Kind'), { target: { value: 'Inspection' } })
    fireEvent.click(await box('Done'))
  })
  await step('saves the visit', saved)
  await step('the visit\'s date is "2026-12-24", its kind is "Inspection" and it is done, in the Admin', async () => {
    await inTheAdmin(planner)
    expect(document.querySelector('[data-field=visit_date]')).toHaveValue('2026-12-24')
    expect(document.querySelector('[data-field=kind]')).toHaveValue('Inspection')
    expect(document.querySelector('[data-field=done]')).toBeChecked()
  })
}, 90_000)

scenario('A visit\'s photo is attached on the app\'s page', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the app "visits" with the visit "VIS-1"', () => theApp(admin))
  await step('a visit planner on the app\'s page for the visit "VIS-1"', async () => {
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner'] })
    await onThePage(planner)
  })
  await step('the visit planner attaches the photo "gate.png" and saves the visit', async () => {
    await useNodeMultipart()
    await screen.findByTestId('attach-btn-photo', {}, LONG)
    fireEvent.change(document.querySelector('[data-attach-input=photo]')!, { target: { files: [pickedFile('gate.png', 'png bytes', 'image/png')] } })
    await screen.findByTestId('attach-preview-photo', {}, LONG)
    await saved()
  })
  await step('the visit\'s photo is "gate.png" in the Admin', async () => {
    await inTheAdmin(planner)
    expect(await screen.findByTestId('attach-link-photo', {}, LONG)).toHaveTextContent('gate.png')
  })
}, 90_000)
