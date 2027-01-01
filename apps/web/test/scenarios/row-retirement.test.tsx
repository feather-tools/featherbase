// row-retirement's fenced scenarios (#1070), each walked step by step in jsdom
// against the real in-process server: the reason a person reads on the form,
// and which plants the list shows. The plants and a retirement a scenario
// starts from are made through the API; retiring,
// reactivating and what the list shows go through the screen.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { tableSlug } from 'shared'
import { describe } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderSession, byTestId, type Session } from '../pg-test'
import { chooseStatus } from '../list-menus'

const scenario = scenarioFor(test, 'row-retirement')
const PLANTS = 'Retirement Plant'
const listPath = `/featherbase/admin/table/${encodeURIComponent(tableSlug(PLANTS))}`
const api = `/api/table/${encodeURIComponent(PLANTS)}`
const WAIT = { timeout: 15_000 }

async function plants(admin: TestClient, first: string, second: string) {
  await admin.post('/api/table_def', {
    name: PLANTS,
    module: 'Custom',
    id_pattern: 'prompt',
    columns: [{ column_name: 'city', label: 'City', column_type: 'Data', in_list_view: true }],
  })
  await admin.post(api, { row_id: first, city: 'Kochi' })
  await admin.post(api, { row_id: second, city: 'Nowhere' })
}

// #1966: Delete keeps the row, and that is how a person takes one out of use.
const remove = (admin: TestClient, plant: string) => admin.delete(`${api}/${encodeURIComponent(plant)}`)

async function openForm(admin: TestClient, plant: string): Promise<{ session: Session }> {
  cleanup()
  const { session } = await renderSession(`${listPath}/row/${encodeURIComponent(plant)}`, admin, { session: WAIT })
  await session.assertText('Record actions')
  return { session }
}

async function openList(admin: TestClient): Promise<{ session: Session }> {
  cleanup()
  const { session } = await renderSession(listPath, admin, { session: WAIT })
  await session.until('the list has rows', () => screen.queryByTestId('list-rows'))
  // #1282 A4: Status is offered once the person's saved list settings are here.
  await session.until('the list has its settings', () => screen.queryByTestId('list-view')?.getAttribute('data-settings') === 'loaded')
  return { session }
}

// Which rows, in which order, and which carry the badge: lists and counts the DSL doesn't read.
/** Each listed row's title: the link that opens it. */
const rowTitles = () =>
  [...screen.getByTestId('list-rows').querySelectorAll('tr td a')].map((a) => a.textContent!.trim())

async function shownPlants(count: number) {
  await waitFor(() => expect(rowTitles()).toHaveLength(count), WAIT)
  return rowTitles()
}

const retiredRowTitles = () =>
  [...screen.getByTestId('list-rows').querySelectorAll('tr')]
    .filter((tr) => within(tr as HTMLElement).queryByTestId('retired-badge'))
    .flatMap((tr) => [...tr.querySelectorAll('td a')].map((a) => a.textContent!.trim()))

describe('row-retirement', () => {
  scenario('A sample plant is retired', async ({ admin }, step) => {
    await step('a table of plants holds "Riverside" and "Sample plant"', () => plants(admin, 'Riverside', 'Sample plant'))
    await step('the user deletes "Sample plant"', async () => {
      const { session } = await openForm(admin, 'Sample plant')
      // Nothing is asked: it is deleted at once, and the list it leads back to says so, with a way to undo it.
      await session.clickButton('Record actions').clickButton('Delete')
        .until('the list says it is deleted', () => screen.queryByTestId('deleted-notice'))
      // By the name its own page gives it: this Table reads a plant by its city.
      expect(screen.getByTestId('deleted-notice')).toHaveTextContent('“Nowhere” deleted')
      expect(screen.getByTestId('toast-action')).toHaveTextContent('Undo')
      expect(screen.queryByTestId('delete-row-dialog')).toBeNull()
    })
    await step('"Sample plant" shows it is deleted, and by whom', async () => {
      const { session } = await openForm(admin, 'Sample plant')
      await session.within(byTestId('retired-badge'), (badge) => badge.assertText('Deleted'))
        .within(byTestId('retired-notice'), (notice) => notice.assertText('Deleted').assertText('Administrator'))
      expect(screen.queryByTestId('retired-reason')).toBeNull()
    })
  }, 40_000)

  scenario('The list leaves the retired plant out', async ({ admin }, step) => {
    await step('a table of plants holds "Riverside" and "Sample plant"', () => plants(admin, 'Riverside', 'Sample plant'))
    await step('"Sample plant" is deleted', () => remove(admin, 'Sample plant'))
    await step('the user opens the list of plants', () => openList(admin))
    await step('the list shows "Riverside" and not "Sample plant"', async () => {
      const shown = await shownPlants(1)
      expect(shown).toEqual(['Riverside'])
      expect(shown).not.toContain('Sample plant')
    })
  }, 40_000)

  scenario('Retired plants shown again', async ({ admin }, step) => {
    await step('a table of plants holds "Riverside" and "Sample plant"', () => plants(admin, 'Riverside', 'Sample plant'))
    await step('"Sample plant" is deleted', () => remove(admin, 'Sample plant'))
    await step('the user opens the list of plants and asks to see deleted rows', async () => {
      const { session } = await openList(admin)
      await chooseStatus('All')
    })
    await step('the list shows "Riverside" and "Sample plant"', async () =>
      expect((await shownPlants(2)).sort()).toEqual(['Riverside', 'Sample plant']))
    await step('only "Sample plant" is marked as deleted', () => expect(retiredRowTitles()).toEqual(['Sample plant']))
  }, 40_000)

  scenario('The plant is back in use', async ({ admin }, step) => {
    await step('a table of plants holds "Riverside" and "Sample plant"', () => plants(admin, 'Riverside', 'Sample plant'))
    await step('"Sample plant" is deleted', () => remove(admin, 'Sample plant'))
    await step('the user restores "Sample plant"', async () => {
      const { session } = await openForm(admin, 'Sample plant')
      await session.within(byTestId('retired-notice'), (notice) => notice.assertText('Deleted'))
        .clickButton('Record actions')
        .clickButton('Restore')
        .until('the retired notice is gone', () => !screen.queryByTestId('retired-notice'))
    })
    await step('the list of plants shows "Riverside" and "Sample plant"', async () => {
      await openList(admin)
      expect((await shownPlants(2)).sort()).toEqual(['Riverside', 'Sample plant'])
    })
  }, 40_000)
})
