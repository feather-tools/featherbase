// #1665: a Table's saved views on a package's page and in the Admin's list, on the same rows, against the in-process
// server.
import { cleanup, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import { scenarioFor } from 'server/test/scenario'
import { LONG, TABLE, leavePantry, names, openAdmin, openPage, pantry } from '../pantry-app'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'saved-views')

afterEach(leavePantry)

const TWO_SHELVES = [['Apricots', 'Top', 5], ['Cumin', 'Bottom', 1]] as const

scenario("A view saved in the Admin opens on a package's page", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the items "Apricots" on the shelf "Top" and "Cumin" on the shelf "Bottom"', async () => {
    user = await pantry(admin, createUser, TWO_SHELVES)
  })
  await step('the user saved the filter "Shelf = Top" as the view "Top shelf" in the Admin', async () => {
    list = await openAdmin(user)
    await userEvent.selectOptions(await within(list).findByTestId('std-filter-shelf', {}, LONG), 'Top')
    await userEvent.click(within(list).getByRole('button', { name: 'Views' }))
    await userEvent.click(await within(list).findByRole('button', { name: 'Save View…' }, LONG))
    await userEvent.type(within(list).getByRole('textbox', { name: 'View name' }), 'Top shelf')
    await userEvent.click(within(list).getByRole('button', { name: 'Save' }))
    await within(list).findByRole('button', { name: 'Top shelf' }, LONG)
    // The page then opens on every item, so only the view narrows it.
    await userEvent.selectOptions(within(list).getByTestId('std-filter-shelf'), '')
    await waitFor(async () => expect((await user.get<{ settings: { filters?: unknown } }>(`/api/user_settings/${encodeURIComponent(TABLE)}`)).settings?.filters).toEqual([]), LONG)
    cleanup()
  })
  await step('the user opens "Top shelf" on the app\'s page', async () => {
    list = await openPage(user)
    await waitFor(() => expect(names(list)).toHaveLength(2), LONG)
    await userEvent.click(await within(list).findByRole('button', { name: 'Top shelf' }, LONG))
  })
  await step('the app\'s page lists only "Apricots"', async () => {
    await waitFor(() => expect(names(list)).toEqual(['Apricots']), LONG)
  })
}, 90_000)

scenario("A view saved on a package's page opens in the Admin", async ({ admin, createUser }, step) => {
  let user = admin
  await step('the items "Apricots" on the shelf "Top" and "Cumin" on the shelf "Bottom"', async () => {
    user = await pantry(admin, createUser, TWO_SHELVES)
  })
  await step('the user narrows the app\'s list to the shelf "Bottom" and saves it as the view "Bottom shelf"', async () => {
    const list = await openPage(user)
    await waitFor(() => expect(names(list)).toHaveLength(2), LONG)
    await userEvent.selectOptions(within(list).getByTestId('std-filter-shelf'), 'Bottom')
    await userEvent.click(within(list).getByRole('button', { name: 'Views' }))
    await userEvent.click(await within(list).findByRole('button', { name: 'Save View…' }, LONG))
    await userEvent.type(within(list).getByRole('textbox', { name: 'View name' }), 'Bottom shelf')
    await userEvent.click(within(list).getByRole('button', { name: 'Save' }))
    await within(list).findByRole('button', { name: 'Bottom shelf' }, LONG)
    await userEvent.selectOptions(within(list).getByTestId('std-filter-shelf'), '')
    await waitFor(async () => expect((await user.get<{ settings: { filters?: unknown } }>(`/api/user_settings/${encodeURIComponent(TABLE)}`)).settings?.filters).toEqual([]), LONG)
  })
  await step('opening "Bottom shelf" in the Admin\'s list of Items lists only "Cumin"', async () => {
    const list = await openAdmin(user)
    await waitFor(() => expect(names(list)).toHaveLength(2), LONG)
    await userEvent.click(await within(list).findByRole('button', { name: 'Bottom shelf' }, LONG))
    await waitFor(() => expect(names(list)).toEqual(['Cumin']), LONG)
  })
  await step('another user who may read the items sees no view "Bottom shelf"', async () => {
    const other = await createUser({ email: 'another@example.com', roles: ['Pantry Reader'] })
    cleanup()
    const list = await openPage(other)
    await waitFor(() => expect(names(list)).toHaveLength(2), LONG)
    expect((await other.get<{ views: unknown[] }>(`/api/saved_views?table=${encodeURIComponent(TABLE)}`)).views).toEqual([])
    expect(within(list).queryByRole('button', { name: 'Bottom shelf' })).not.toBeInTheDocument()
  })
}, 90_000)

scenario("Reset on a package's page brings back the Table's default list", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the item "Apricots" on the shelf "Top", and the user took the column "Shelf" off their list', async () => {
    user = await pantry(admin, createUser, [['Apricots', 'Top', 5]])
    await user.put(`/api/user_settings/${encodeURIComponent(TABLE)}`, { hiddenCols: ['shelf'] })
  })
  await step("the user chooses Reset to the Table's Default on the app's page", async () => {
    list = await openPage(user)
    await waitFor(() => expect(names(list)).toEqual(['Apricots']), LONG)
    expect(within(list).queryByTestId('col-shelf')).not.toBeInTheDocument()
    await userEvent.click(within(list).getByRole('button', { name: 'Views' }))
    await userEvent.click(within(list).getByRole('button', { name: "Reset to the Table's Default" }))
  })
  await step('the app\'s list has the column "Shelf" again', async () => {
    expect(await within(list).findByTestId('col-shelf', {}, LONG)).toBeInTheDocument()
  })
  await step("Reset to the Table's Default is no longer offered", async () => {
    await userEvent.click(within(list).getByRole('button', { name: 'Views' }))
    expect(within(list).queryByRole('button', { name: "Reset to the Table's Default" })).not.toBeInTheDocument()
  })
}, 90_000)

