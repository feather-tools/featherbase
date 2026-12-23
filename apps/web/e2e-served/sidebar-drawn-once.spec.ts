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

// Between apps a page does load. What must hold is its first frame: `pagereveal` is said just before it is painted.
// The server is slow to answer, and an app's own script slow to come, as on a poor connection.
interface FirstFrame { rows: string[]; account: string | null; recent: string[]; left: number | null; top: number | null; width: number | null }
declare global { interface Window { firstFrame?: FirstFrame; frameThen?: Element | null } }

async function watchFirstFrames(page: Page) {
  await page.addInitScript(() => {
    const sidebar = () => document.querySelector('featherbase-sidebar') ?? document.querySelector<HTMLElement>('[data-testid=admin-sidebar]')
    window.addEventListener('pagereveal', () => {
      const element = sidebar()
      const inside = element?.shadowRoot ?? element
      const words = (at: string) => [...(inside?.querySelectorAll(at) ?? [])].map((found) => found.textContent ?? '')
      const box = element?.getBoundingClientRect()
      window.firstFrame = {
        rows: words('[data-sidebar-section] a'), account: words('[data-testid=session-user]')[0] ?? null, recent: words('[data-testid=sidebar-recent]'),
        left: box?.left ?? null, top: box?.top ?? null, width: box?.width ?? null,
      }
      window.frameThen = element?.shadowRoot?.querySelector('.sidebar-frame') ?? null
    })
  })
}
async function slowServer(page: Page) {
  const late = (ms: number) => async (route: { continue: () => Promise<void> }) => { await new Promise((done) => setTimeout(done, ms)); await route.continue().catch(() => {}) }
  await page.route('**/api/**', late(1500))
  await page.route('**/stockroom/main.js', late(700))
}
async function goTo(page: Page, app: string) {
  await page.getByRole('button', { name: /^Switch application/ }).click()
  await page.getByRole('menuitemradio', { name: app }).click()
}
/** The Admin and the app opened once in this tab, so it remembers both; the test ends on the Admin's page. */
async function openBoth(page: Page) {
  await page.goto('/stockroom/?page=all')
  await expect(appRow(page, 'On Shelves')).toContainText('2')
  await expect(page.getByTestId('sidebar-recent').first()).toBeVisible()
  await page.goto('/featherbase/admin')
  await expect(page.getByTestId('home-page-nav').getByRole('link').first()).toBeVisible()
  await expect(page.getByTestId('sidebar-recent').first()).toBeVisible()
}

test("an app's first frame has its sidebar, and the app's page takes over that one", async ({ page }) => {
  await openBoth(page)
  await watchFirstFrames(page)
  await slowServer(page)
  await goTo(page, 'Stockroom')
  await page.waitForURL(/stockroom/)
  await expect.poll(() => page.evaluate(() => window.firstFrame)).toMatchObject({
    rows: [expect.stringContaining('Everything'), expect.stringContaining('On Shelves'), expect.stringContaining('In Boxes')],
    account: expect.stringContaining('Administrator'), recent: expect.arrayContaining([expect.stringContaining('Everything')]), left: 0, width: 240,
  })
  await expect(heading(page, 'Everything')).toBeVisible()
  await expect(page.getByText('Blue pen')).toBeVisible()
  expect(await page.locator('featherbase-sidebar').count()).toBe(1)
  expect(await page.evaluate(() => window.frameThen !== null && window.frameThen === document.querySelector('.page featherbase-sidebar')?.shadowRoot?.querySelector('.sidebar-frame'))).toBe(true)
})

test("the Admin's first frame has its sidebar, with its modules and Recently Opened", async ({ page }) => {
  await openBoth(page)
  const modules = await page.getByTestId('home-page-nav').getByRole('link').allTextContents()
  await page.goto('/stockroom/?page=all')
  await expect(appRow(page, 'On Shelves')).toContainText('2')
  await watchFirstFrames(page)
  await slowServer(page)
  await goTo(page, 'Featherbase')
  await page.waitForURL(/admin/, { timeout: 20_000 })
  await expect.poll(() => page.evaluate(() => window.firstFrame)).toMatchObject({
    rows: expect.arrayContaining(modules), account: expect.stringContaining('Administrator'),
    recent: expect.arrayContaining([expect.stringContaining('Everything')]), left: 0, top: 0, width: 240,
  })
  // A banner that comes later is over the page, and moves nothing in the sidebar.
  await expect(page.getByTestId('setup-banner')).toBeVisible()
  expect((await page.getByTestId('admin-sidebar').boundingBox())?.y).toBe(0)
})

test("in the dark theme an app's page is dark before the app has painted it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await openBoth(page)
  const canvas = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await page.addInitScript(() => {
    window.addEventListener('pagereveal', () => {
      sessionStorage.setItem('first-canvas', JSON.stringify([document.documentElement.hasAttribute('data-theme'), getComputedStyle(document.body).backgroundColor]))
    })
  })
  await slowServer(page)
  await goTo(page, 'Stockroom')
  await expect(heading(page, 'Everything')).toBeVisible()
  // The app itself had painted nothing yet.
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('first-canvas')!))).toEqual([false, canvas])
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(canvas)
})
