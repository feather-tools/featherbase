import { test, expect, adminAuth, type APIRequestContext, type Page } from './fixtures'

// #2017: what only a real browser and a real keyboard can witness of the Admin's windows that are built on the kit's
// Dialog and ConfirmDialog. Each holds the keyboard until it is closed, Escape closes it wherever the focus was, a click
// outside closes it but text selected out of it does not, and the focus goes back to what opened it. How one looks and
// what its answers do is tested where each is (test/). "Leave without saving?" has its own spec (leave-question).

test.use({ viewport: { width: 1280, height: 800 } })

const TABLE = 'Window Desk'
const listUrl = `/featherbase/admin/table/${encodeURIComponent(TABLE)}`
const recordUrl = (row: string) => `${listUrl}/row/${encodeURIComponent(row)}`

/** A Table with two records. Repeatable on the same database. */
async function seed(request: APIRequestContext) {
  const headers = await adminAuth(request)
  const made = await request.post('/api/table_def', { headers, data: { name: TABLE, id_pattern: 'prompt', title_column: 'label', columns: [
    { column_name: 'label', column_type: 'Data', in_list_view: true },
  ] } })
  expect([200, 201, 409]).toContain(made.status())
  for (const row_id of ['W-1', 'W-2']) {
    const saved = await request.post(`/api/table/${encodeURIComponent(TABLE)}`, { headers, data: { row_id, label: `Desk ${row_id}` } })
    expect([200, 201, 409]).toContain(saved.status())
  }
  const person = await request.post('/api/table/Person', { headers, data: { full_name: 'Devi Kumar' } })
  expect(person.ok(), await person.text()).toBe(true)
  return { person: (await person.json() as { row_id: string }).row_id }
}

/** From a record's actions menu: the menu closes as the window opens, so its button is where the focus goes back to. */
const fromRecordActions = (testId: string) => async (page: Page) => {
  await page.getByRole('button', { name: 'Record actions' }).click()
  await page.getByTestId(testId).click()
}

const WINDOWS: { name: string; url: (made: { person: string }) => string; open: (page: Page) => Promise<unknown>; window: string; starts: string; back: string }[] = [
  { name: 'Delete a record', url: () => recordUrl('W-1'), open: fromRecordActions('form-delete'), window: 'delete-row-dialog', starts: 'Cancel', back: 'Record actions' },
  { name: 'Retire', url: () => recordUrl('W-1'), open: fromRecordActions('form-retire'), window: 'retire-row-dialog', starts: 'Reason', back: 'Record actions' },
  // Its field opens its list as soon as it is reached, so the window itself has the focus until the person goes there.
  { name: 'Merge Into…', url: ({ person }) => `/featherbase/admin/table/person/row/${person}`, open: fromRecordActions('form-merge'), window: 'merge-dialog', starts: 'the window', back: 'Record actions' },
  { name: 'Delete a Table', url: () => listUrl, window: 'delete-table-dialog', starts: 'Cancel', back: 'Delete Table…',
    open: async (page) => {
      if (!await page.getByTestId('delete-table').isVisible()) {
        await page.getByRole('button', { name: 'More' }).click()
        await page.getByTestId('open-table-settings').click()
      }
      await page.getByTestId('delete-table').click()
    } },
  { name: "Make This the Table's Default", url: () => listUrl, window: 'table-default-dialog', starts: 'Make Default', back: 'Views',
    open: async (page) => {
      await page.getByRole('button', { name: 'Views' }).click()
      await page.getByRole('button', { name: "Make This the Table's Default…" }).click()
    } },
]

/** Where the focus is: in the window, or on the page behind it. */
const focusIn = (page: Page, window: string) => page.evaluate((id) => {
  const open = document.querySelector(`[data-testid="${id}"]`)
  return !!open && open.contains(document.activeElement)
}, window)

for (const each of WINDOWS) {
  test(`${each.name}: the window holds the keyboard, and Escape or a click outside closes it`, async ({ session, request }) => {
    const made = await seed(request)
    await session
      .visit(each.url(made))
      .step('it opens with the focus where the work starts', async ({ page }) => {
        await each.open(page)
        await expect(page.getByTestId(each.window)).toBeVisible()
        const window = page.getByTestId(each.window)
        await expect(each.starts === 'the window' ? window : window.getByLabel(each.starts).or(window.getByRole('button', { name: each.starts }))).toBeFocused()
      })
      .step('Tab and Shift+Tab never reach the page behind', async ({ page }) => {
        for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
          await page.keyboard.press(key)
          expect(await focusIn(page, each.window), key).toBe(true)
        }
      })
      .step('it is over the whole page, the top bar too', async ({ page }) => {
        expect(await page.evaluate((id) => {
          const cover = document.querySelector(`[data-testid="${id}"]`)!.parentElement!
          return [[4, 4], [window.innerWidth - 4, 4], [4, window.innerHeight - 4], [window.innerWidth / 2, 24]].map(([x, y]) => cover.contains(document.elementFromPoint(x!, y!)))
        }, each.window)).toEqual([true, true, true, true])
      })
      .step('text selected from inside to outside does not close it', async ({ page }) => {
        const box = (await page.getByTestId(each.window).boundingBox())!
        await page.mouse.move(box.x + 30, box.y + 28)
        await page.mouse.down()
        await page.mouse.move(box.x - 60, box.y + 28, { steps: 4 })
        await page.mouse.up()
        await expect(page.getByTestId(each.window)).toBeVisible()
      })
      .step('Escape closes it even when the focus is nowhere in it, and the focus is back where it was opened', async ({ page }) => {
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
        await page.keyboard.press('Escape')
        await expect(page.getByTestId(each.window)).toHaveCount(0)
        await expect(page.getByRole('button', { name: each.back })).toBeFocused()
      })
      .step('a click outside closes it too', async ({ page }) => {
        await each.open(page)
        await expect(page.getByTestId(each.window)).toBeVisible()
        await page.mouse.click(12, 400)
        await expect(page.getByTestId(each.window)).toHaveCount(0)
      })
  })
}

test('Merge Into…: with the list of people open, the first Escape closes the list and the second the window', async ({ session, request }) => {
  const { person } = await seed(request)
  await session
    .visit(`/featherbase/admin/table/person/row/${person}`)
    .step('open the list', async ({ page }) => {
      await fromRecordActions('form-merge')(page)
      await expect(page.getByTestId('merge-dialog')).toBeFocused()
      await page.keyboard.press('Tab')
      const box = page.getByTestId('merge-dialog').getByRole('combobox', { name: 'The Other Record' })
      await expect(box).toBeFocused()
      await expect(box).toHaveAttribute('aria-expanded', 'true')
    })
    .step('Escape, twice', async ({ page }) => {
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('merge-dialog').getByRole('combobox', { name: 'The Other Record' })).toHaveAttribute('aria-expanded', 'false')
      await expect(page.getByTestId('merge-dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('merge-dialog')).toHaveCount(0)
    })
})

test('a record open beside its list: Escape in its window closes the window, not the record', async ({ session, request }) => {
  await seed(request)
  await session
    .visit(listUrl)
    .step('open the record beside the list, and ask to delete it', async ({ page }) => {
      await page.getByText('Desk W-1', { exact: true }).first().click()
      await fromRecordActions('form-delete')(page)
      await expect(page.getByTestId('delete-row-dialog')).toBeVisible()
    })
    .step('Escape', async ({ page }) => {
      const at = page.url()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('delete-row-dialog')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Record actions' })).toBeFocused()
      expect(page.url()).toBe(at)
    })
})
