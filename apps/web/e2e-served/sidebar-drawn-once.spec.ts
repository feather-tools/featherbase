// #1768: the sidebar is drawn once. Only a real browser says whether a page loaded, whether an element on it is the
// same one as before, and what was on its first frame, so these run on the built app, served as production serves it.
import { test, expect, type Page } from '@playwright/test'

const ADMIN = { usr: 'Administrator', pwd: process.env.ADMIN_PASSWORD ?? 'admin' }

test.beforeAll(async ({ request }) => {
  const answer = await request.post('/api/login', { data: ADMIN })
  const headers = { Authorization: `Bearer ${((await answer.json()) as { token: string }).token}` }
  expect([201, 409]).toContain((await request.post('/api/install_app', { headers, data: { name: 'stockroom' } })).status())
  for (const [row_id, item_name, place] of [['PEN', 'Blue pen', 'Shelves'], ['PAD', 'Note pad', 'Shelves'], ['TAPE', 'Tape', 'Boxes']])
    expect([201, 409]).toContain((await request.post('/api/save_row', { headers, data: { table: 'stockroom.item', row: { row_id, item_name, place } } })).status())
})

test.beforeEach(async ({ page }) => {
  await page.goto('/featherbase/login')
  await page.fill('input[name=email]', ADMIN.usr)
  await page.fill('input[name=password]', ADMIN.pwd)
  await page.click('button[type=submit]')
  await expect(page.getByTestId('session-user')).toBeVisible()
})

const appRow = (page: Page, words: string) => page.getByTestId('sidebar-slot-sections').getByRole('link', { name: words })
const heading = (page: Page, words: string) => page.getByRole('heading', { level: 1, name: words })

test("a row whose address uses ? opens with no page load, in the same sidebar", async ({ page }) => {
  await page.goto('/stockroom/?page=all')
  await expect(appRow(page, 'On Shelves')).toContainText('2')
  let loads = 0
  page.on('request', (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads++ })
  const rows = await page.getByTestId('sidebar-slot-sections').getByRole('link').elementHandles()

  await appRow(page, 'On Shelves').click()
  await expect(heading(page, 'On Shelves')).toBeVisible()
  await expect(appRow(page, 'On Shelves')).toHaveAttribute('aria-current', 'page')
  await expect(appRow(page, 'On Shelves')).toBeFocused()
  await page.goBack()
  await expect(heading(page, 'Everything')).toBeVisible()
  await expect(appRow(page, 'Everything')).toHaveAttribute('aria-current', 'page')
  await page.goForward()
  await expect(heading(page, 'On Shelves')).toBeVisible()

  expect(loads).toBe(0)
  expect(await Promise.all(rows.map((row) => row.evaluate((element) => element.isConnected)))).toEqual([true, true, true])
})
