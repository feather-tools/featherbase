// #1242 (admin-lists 2), #1623: a Table's list keeps its List actions and a link to Table Settings in one ⋯ More
// menu, and how it is drawn in a Views menu in the toolbar. Tests reach them here.
import { fireEvent, screen, within, type BoundFunctions, type queries } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

type Scope = BoundFunctions<typeof queries>
type Wait = { timeout: number } | undefined
/** #1623: List actions sit in More; Table Settings is the page More opens; Views holds how the list is drawn. */
export type ListMenu = 'List actions' | 'Table Settings' | 'Views'

const opener = (menu: ListMenu) => (menu === 'Views' ? /^Views$/ : /^More$/)

/** Opens the menu that holds `menu` and returns that group, to find its items in. For Table Settings it
 *  follows More → Table Settings and returns the page. */
export async function openListMenu(menu: ListMenu, scope: Scope = screen, wait?: Wait) {
  const button = await scope.findByRole('button', { name: opener(menu) }, wait)
  if (button.getAttribute('aria-expanded') !== 'true') await userEvent.click(button)
  if (menu !== 'Table Settings') return within(await scope.findByRole('group', { name: menu }, wait))
  await userEvent.click(await scope.findByTestId('open-table-settings', {}, wait))
  return within(await screen.findByTestId('table-settings', {}, wait ?? { timeout: 10_000 }))
}

/** Whether the list offers `menu` at all: opens More (or Views) if it is there,
 *  so an absent group is truly absent, not merely closed. */
export async function hasListMenu(menu: ListMenu, scope: Scope = screen): Promise<boolean> {
  const button = scope.queryByRole('button', { name: opener(menu) })
  if (!button) return false
  if (button.getAttribute('aria-expanded') !== 'true') await userEvent.click(button)
  if (menu === 'Table Settings') return scope.queryByTestId('open-table-settings') !== null
  return scope.queryByRole('group', { name: menu }) !== null
}

/** #1623: the Views menu, opened if it is closed. Layout, Rows, Choose Columns and Tree Of All live in it. */
export async function openViews(scope: Scope = screen, wait?: Wait) {
  return openListMenu('Views', scope, wait)
}

/** #1623: the Layout switch under Views, opening Views at once if it is closed (no waiting: for checks read inline). */
export function layoutSwitch() {
  if (!screen.queryByTestId('layout-switch')) fireEvent.click(screen.getByRole('button', { name: 'Views' }))
  return within(screen.getByTestId('layout-switch'))
}

/** The layouts the switch shows as chosen, by their words. */
export const pressedLayouts = () => layoutSwitch().getAllByRole('button')
  .filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)

/** #1623: Views → Choose Columns…, and the columns' menu it opens. */
export async function openColumns(scope: Scope = screen, wait?: Wait) {
  if (!scope.queryByTestId('list-columns-popup')) {
    const views = await openViews(scope, wait)
    await userEvent.click(await views.findByTestId('list-columns', {}, wait))
  }
  return within(await scope.findByTestId('list-columns-popup', {}, wait))
}

/** #1623: Views → Tree Of All, once the Table's links are known (it is offered only where there are some). */
export async function chooseTreeOfAll(scope: Scope = screen, wait?: Wait) {
  const views = await openViews(scope, wait)
  await userEvent.click(await views.findByRole('button', { name: 'Tree Of All' }, wait ?? { timeout: 10_000 }))
}

/** #1623: picks Active, Retired or All under Status, once the person's list settings are here. */
export async function chooseStatus(status: 'Active' | 'Retired' | 'All', scope: Scope = screen, wait?: Wait) {
  const group = within(await scope.findByRole('group', { name: 'Status' }, wait))
  await userEvent.click(group.getByRole('button', { name: status }))
}

/** #1623: the Admin's tools (New Table, Import Data, Access Tokens, Jobs and the rest) are on the Settings page,
 *  opened from Settings at the sidebar's foot. Opens it and waits until it shows. */
export async function openSettings(wait?: Wait) {
  if (!screen.queryByTestId('settings-page')) await userEvent.click(await screen.findByTestId('settings-link', {}, wait))
  return within(await screen.findByTestId('settings-page', {}, wait ?? { timeout: 10_000 }))
}
