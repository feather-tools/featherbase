// #1670: the platform's record and person picker on a package's page (test-apps/visits, ./visits-page). The Admin half
// is the real Admin form. Both against the in-process server, as a person with the app's role.
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { rowHref } from 'shared'
import { discoverPackages } from 'server/src/runtime-packages'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { test } from '../pg-test'
import { LONG, VISITS, mayReadNames, offered, onThePage, savedAndShownInTheAdmin, theApp, typeInto } from './visits-page'

const scenario = scenarioFor(test, 'core-forms')

scenario('A visit\'s site is picked by a few letters on the app\'s page', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the app "visits" with the sites "North Yard" and "South Dock"', async () => {
    await theApp(admin)
    await admin.post('/api/save_row', { table: 'visits.site', row: { row_id: 'S-NORTH', site_name: 'North Yard' } })
    await admin.post('/api/save_row', { table: 'visits.site', row: { row_id: 'S-SOUTH', site_name: 'South Dock' } })
  })
  await step('a visit planner on the app\'s page for the visit "VIS-1"', async () => {
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner'] })
    await onThePage(planner)
  })
  await step('the visit planner types "Yard" into the site picker', () => typeInto(0, 'Yard'))
  await step('the visit planner is offered only "North Yard"', () => waitFor(() => expect(offered()).toEqual(['North Yard']), LONG))
  await step('the visit planner picks "North Yard" and saves the visit', () => { fireEvent.mouseDown(screen.getByText('North Yard')) })
  await step('the visit\'s site is "North Yard" in the Admin', () => savedAndShownInTheAdmin(planner, 'site', 'North Yard'))
}, 90_000)

scenario('A visit\'s chosen site opens from beside its box', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the app "visits" with the site "North Yard"', async () => {
    expect(await discoverPackages([VISITS])).toEqual([])
    await admin.post('/api/install_app', { name: 'visits' })
    await admin.post('/api/save_row', { table: 'visits.site', row: { row_id: 'S-NORTH', site_name: 'North Yard' } })
  })
  await step('the visit "VIS-1" at "North Yard"', async () => {
    await admin.post('/api/save_row', { table: 'visits.visit', row: { row_id: 'VIS-1', title: 'Check the gate', site: 'S-NORTH' } })
  })
  await step('a visit planner opens the app\'s page for the visit "VIS-1"', async () => {
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner'] })
    await onThePage(planner)
  })
  await step('beside the site picker is a way to open "North Yard"', async () => {
    const way = await screen.findByTestId('link-open-site', {}, LONG)
    await waitFor(() => expect(way).toHaveAccessibleName('Open North Yard'), LONG)
    expect(way).toHaveAttribute('href', rowHref('visits.site', 'S-NORTH'))
  })
}, 90_000)

scenario('A visit\'s lead is picked by name on the app\'s page', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the people "Asha Rao" and "Ben Ortiz"', async () => {
    await theApp(admin)
    await createUser({ email: 'asha@example.test', fullName: 'Asha Rao' })
    await createUser({ email: 'ben@example.test', fullName: 'Ben Ortiz' })
  })
  await step('a visit planner who may read people\'s names', async () => {
    await mayReadNames(admin)
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner', 'Name Reader'] })
  })
  await step('the visit planner on the app\'s page for the visit "VIS-1"', () => onThePage(planner))
  await step('the visit planner types "Asha" into the lead picker', () => typeInto(1, 'Asha'))
  await step('the visit planner is offered "Asha Rao" by name', () => waitFor(() => expect(offered()).toEqual(['Asha Rao']), LONG))
  await step('the visit planner picks "Asha Rao" and saves the visit', () => { fireEvent.mouseDown(screen.getByText('Asha Rao')) })
  await step('the visit\'s lead is "Asha Rao" in the Admin', () => savedAndShownInTheAdmin(planner, 'lead', 'Asha Rao'))
}, 90_000)

scenario('Someone who may not look people up is told so', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the people "Asha Rao" and "Ben Ortiz"', async () => {
    await theApp(admin)
    await createUser({ email: 'asha@example.test', fullName: 'Asha Rao' })
    await createUser({ email: 'ben@example.test', fullName: 'Ben Ortiz' })
  })
  await step('a visit planner who may not read people', async () => {
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner'] })
  })
  await step('the visit planner on the app\'s page for the visit "VIS-1"', () => onThePage(planner))
  await step('the visit planner types "Asha" into the lead picker', () => typeInto(1, 'Asha'))
  await step('the visit planner is told they can\'t look people up here', async () => {
    expect(await screen.findByRole('alert', {}, LONG)).toHaveTextContent("You can't look people up here.")
  })
  await step('no one is offered', () => { expect(offered()).toEqual([]) })
}, 90_000)
