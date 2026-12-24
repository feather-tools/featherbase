// #1800: a person's choices, in real browsers: the Admin's sidebar and a made-up app's own layout, the same in a second
// browser for the same person and nobody else's; and between two pages, in place on the first frame.
import { test, expect, type Browser, type Page } from '@playwright/test'

const ADMIN = { usr: 'Administrator', pwd: process.env.ADMIN_PASSWORD ?? 'admin' }
const PEOPLE = ['asha', 'bala'].map((name) => ({ usr: `${name}.choices@example.test`, pwd: `${name}-choices-1800` }))

test.beforeAll(async ({ request }) => {
  const answer = await request.post('/api/login', { data: ADMIN })
  const headers = { Authorization: `Bearer ${((await answer.json()) as { token: string }).token}` }
  expect([201, 409]).toContain((await request.post('/api/install_app', { headers, data: { name: 'stockroom' } })).status())
  // They may open the Admin, but are not System Managers: the Admin's offer to set up is for the time before a second one.
  expect((await request.post('/api/save_row', { headers, data: { table: 'Role', row: { row_id: 'Choices Reader' } } })).status()).toBe(201)
  expect((await request.post('/api/save_row', { headers, data: { table: 'Permission', row: { ref_table: 'Person', role: 'Choices Reader', operation: 'read' } } })).status()).toBe(201)
  for (const { usr, pwd } of PEOPLE) {
    const made = await request.post('/api/save_row', { headers, data: { table: 'Person', row: { email: usr, full_name: usr, roles: [{ role: 'Choices Reader' }] } } })
    expect(made.status(), await made.text()).toBe(201)
    const set = await request.post('/api/set_password', { headers, data: { user: ((await made.json()) as { row_id: string }).row_id, password: pwd } })
    expect(set.status(), await set.text()).toBe(200)
  }
})

/** A browser of its own, signed in. */
async function signedIn(browser: Browser, person: { usr: string; pwd: string }): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto('/featherbase/login')
  await page.fill('input[name=email]', person.usr)
  await page.fill('input[name=password]', person.pwd)
  await page.click('button[type=submit]')
  await expect(page.getByTestId('session-user')).toBeVisible()
  return page
}
const widthOf = async (page: Page, at: string) => (await page.locator(at).boundingBox())?.width
const kept = (page: Page) => page.waitForResponse((answer) => answer.request().method() === 'PUT' && answer.url().includes('/api/app_choices/') && answer.ok())

test("a choice made in one browser is there in another for the same person, and not for someone else", async ({ browser }) => {
  const [asha, bala] = PEOPLE
  const first = await signedIn(browser, asha!)
  await first.goto('/stockroom/?page=all')
  await expect(first.getByRole('button', { name: 'Shown as: List' })).toBeVisible()
  await Promise.all([kept(first), first.getByRole('button', { name: 'Shown as: List' }).click()])
  await Promise.all([kept(first), first.getByTestId('sidebar-collapse').click()])

  const second = await signedIn(browser, asha!)
  await expect.poll(() => widthOf(second, '[data-testid=admin-sidebar]')).toBe(56)
  await second.goto('/stockroom/?page=all')
  await expect(second.getByRole('button', { name: 'Shown as: Tiles' })).toBeVisible()
  await expect.poll(() => widthOf(second, '.page featherbase-sidebar')).toBe(56)

  const other = await signedIn(browser, bala!)
  await expect(other.getByTestId('home-page-nav').getByRole('link').first()).toBeVisible()
  expect(await widthOf(other, '[data-testid=admin-sidebar]')).toBe(240)
  await other.goto('/stockroom/?page=all')
  await expect(other.getByRole('button', { name: 'Shown as: List' })).toBeVisible()
  expect(await widthOf(other, '.page featherbase-sidebar')).toBe(240)
})

test('from page to page and app to app, no choice is first drawn as its start value', async ({ browser }) => {
  const page = await signedIn(browser, PEOPLE[1]!)
  await page.goto('/stockroom/?page=all')
  await Promise.all([kept(page), page.getByRole('button', { name: 'Shown as: List' }).click()])
  await Promise.all([kept(page), page.getByTestId('sidebar-collapse').click()])
  // Everything a page draws from its first frame on, with the platform slow to answer.
  await page.context().addInitScript(() => {
    const seen: { widths: number[]; layouts: string[] } = { widths: [], layouts: [] }
    Object.assign(window, { seen })
    const look = () => {
      const sidebar = document.querySelector('featherbase-sidebar') ?? document.querySelector('[data-testid=admin-sidebar]')
      const width = Math.round(sidebar?.getBoundingClientRect().width ?? 0)
      if (width && !seen.widths.includes(width)) seen.widths.push(width)
      const layout = [...document.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Shown as'))?.textContent
      if (layout && !seen.layouts.includes(layout)) seen.layouts.push(layout)
      requestAnimationFrame(look)
    }
    look()
  })
  await page.context().route('**/api/**', async (route) => { await new Promise((done) => setTimeout(done, 800)); await route.continue().catch(() => {}) })
  const seen = (on = page) => on.evaluate(() => (window as unknown as { seen: { widths: number[]; layouts: string[] } }).seen)

  await page.reload()
  await expect(page.getByRole('button', { name: 'Shown as: Tiles' })).toBeVisible()
  await page.waitForTimeout(1500)
  expect(await seen()).toEqual({ widths: [56], layouts: ['Shown as: Tiles'] })

  await page.goto('/featherbase/admin')
  await expect(page.getByTestId('home-page')).toBeVisible()
  await page.waitForTimeout(1500)
  expect((await seen()).widths).toEqual([56])

  await page.goto('/stockroom/?page=all')
  await expect(page.getByRole('button', { name: 'Shown as: Tiles' })).toBeVisible()
  await page.waitForTimeout(1500)
  expect(await seen()).toEqual({ widths: [56], layouts: ['Shown as: Tiles'] })

  // A new tab, which has seen nothing itself.
  const tab = await page.context().newPage()
  await tab.goto('/stockroom/?page=all')
  await expect(tab.getByRole('button', { name: 'Shown as: Tiles' })).toBeVisible()
  await tab.waitForTimeout(1500)
  expect(await seen(tab)).toEqual({ widths: [56], layouts: ['Shown as: Tiles'] })
})
