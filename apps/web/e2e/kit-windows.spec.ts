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
  await request.post('/api/table/Person', { headers, data: { full_name: 'Ravi Kumar' } })
  return { person: (await person.json() as { row_id: string }).row_id }
}

/** From a record's actions menu: the menu closes as the window opens, so its button is where the focus goes back to. */
const fromRecordActions = (testId: string) => async (page: Page) => {
  await page.getByRole('button', { name: 'Record actions' }).click()
  await page.getByTestId(testId).click()
}

/** Presses a button as the keyboard does: the focus is on it as it goes ahead. */
const press = (testId: string) => async (page: Page) => {
  await expect(page.getByTestId(testId)).toBeEnabled()
  await page.getByTestId(testId).press('Enter')
}

/** The Apps page as it is once the made-up app is installed: nothing is installed for the specs beside this one. */
const openDisable = async (page: Page) => {
  const app = page.getByRole('button', { name: 'Disable app' })
  if (!await app.isVisible()) {
    await page.route('**/api/apps', async (route) => {
      const real = await (await route.fetch()).json() as { catalog: { name: string }[]; installed: unknown[] }
      await route.fulfill({ json: { ...real, catalog: real.catalog.map((each) => each.name === 'other' ? { ...each, installed: true } : each), installed: [...real.installed, { name: 'other', enabled: true }] } })
    })
    await page.reload()
    await page.getByRole('button', { name: /^Other tasks/ }).click()
  }
  await app.click()
}

/** The bar while a tester acts as Devi Kumar with two changes made, as the server would say it. */
const openExit = async (page: Page, session: Parameters<Page['route']>[1] = (route) => route.request().method() === 'GET' ? route.fulfill({ json: SESSION }) : route.fallback()) => {
  if (!await page.getByTestId('view-as-exit').isVisible()) {
    await page.route('**/api/view_as', (route) => route.fulfill({ json: { may: true, mode: 'act', people: 'platform', recent: [], frequent: [], minutes: 60,
      viewing: { person: 'devi', name: 'Devi Kumar', expires_at: new Date(Date.now() + 3e6).toISOString(), acting: true, tester_name: 'Administrator', session: 'act_1', changes: 2 } } }))
    await page.route(/sessions\/act_1(\/undo)?$/, session)
    await page.reload()
  }
  await page.getByTestId('view-as-exit').click()
}
const SESSION = { session: 'act_1', tester: 'tester', tester_name: 'Administrator', started_at: '2027-01-01T04:00:00Z', ended_at: null, undone_at: null, undone_by_name: null, people: ['Devi Kumar'],
  changes: [{ id: 1, table: TABLE, row: 'W-1', title: 'Desk W-1', kind: 'changed', person: 'devi', person_name: 'Devi Kumar', at: '2027-01-01T04:01:00Z', changed: [], can_open: true, undone: false, skipped: null }] }

// The eighth window, viewing only, is drawn on an app's page alone, and no app here draws it: its story has these checks.
const WINDOWS: { name: string; url: (made: { person: string }) => string; open: (page: Page) => Promise<unknown>; window: string; starts: string; back: string
  /** Fills in what it needs and presses its answer, with the keyboard; `asks`: what that sends. */
  answer: (page: Page) => Promise<void>; asks: { method: string; url: RegExp } }[] = [
  { name: 'Delete a record', url: () => recordUrl('W-1'), open: fromRecordActions('form-delete'), window: 'delete-row-dialog', starts: 'Cancel', back: 'Record actions',
    answer: press('delete-row-confirm'), asks: { method: 'DELETE', url: /\/api\/table\/Window/ } },
  { name: 'Retire', url: () => recordUrl('W-1'), open: fromRecordActions('form-retire'), window: 'retire-row-dialog', starts: 'Reason', back: 'Record actions',
    answer: async (page) => { await page.getByTestId('retire-reason').fill('Broken'); await press('retire-row-confirm')(page) }, asks: { method: 'POST', url: /:retire/ }, },
  // Its field opens its list as soon as it is reached, so the window itself has the focus until the person goes there.
  { name: 'Merge Into…', url: ({ person }) => `/featherbase/admin/table/person/row/${person}`, open: fromRecordActions('form-merge'), window: 'merge-dialog', starts: 'the window', back: 'Record actions',
    answer: async (page) => {
      const window = page.getByTestId('merge-dialog')
      await window.getByRole('combobox').fill('Ravi Kumar')
      await window.getByRole('button', { name: /^Ravi Kumar/ }).first().click()
      await press('merge-confirm')(page)
    }, asks: { method: 'POST', url: /:merge_into/ } },
  { name: 'Delete a Table', url: () => listUrl, window: 'delete-table-dialog', starts: 'Cancel', back: 'Delete Table…',
    answer: press('delete-table-confirm'), asks: { method: 'DELETE', url: /\/api\/table_def\// },
    open: async (page) => {
      if (!await page.getByTestId('delete-table').isVisible()) {
        await page.getByRole('button', { name: 'More' }).click()
        await page.getByTestId('open-table-settings').click()
      }
      await page.getByTestId('delete-table').click()
    } },
  { name: "Make This the Table's Default", url: () => listUrl, window: 'table-default-dialog', starts: 'Make Default', back: 'Views',
    answer: press('table-default-confirm'), asks: { method: 'PUT', url: /table_view_default/ },
    open: async (page) => {
      await page.getByRole('button', { name: 'Views' }).click()
      await page.getByRole('button', { name: "Make This the Table's Default…" }).click()
    } },
  { name: 'Disable an app', url: () => '/featherbase/admin/apps', open: openDisable, window: 'disable-app-dialog', starts: 'Cancel', back: 'Disable app',
    answer: press('disable-app-confirm'), asks: { method: 'POST', url: /set_app_enabled/ } },
  { name: 'Exit Act as', url: () => '/featherbase/admin/all-tables', open: openExit, window: 'exit-act-as', starts: 'Keep them', back: 'Exit',
    answer: press('exit-undo'), asks: { method: 'POST', url: /sessions\/act_1\/undo/ } },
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
      .step('it is white and raised, as every window is', async ({ page }) => {
        await expect(page.getByTestId(each.window)).toHaveCSS('background-color', 'rgb(255, 255, 255)')
        await expect(page.getByTestId(each.window)).toHaveCSS('box-shadow', /rgba?\(\d+, \d+, \d+, 0\.[0-9]*[1-9]/)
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
        await expect(page.getByRole('button', { name: each.back, exact: true })).toBeFocused()
      })
      .step('a click outside closes it too', async ({ page }) => {
        await each.open(page)
        await expect(page.getByTestId(each.window)).toBeVisible()
        // With the mouse still down on the dimmed page, the keyboard is still the window's.
        await page.mouse.move(12, 400)
        await page.mouse.down()
        await page.keyboard.press('Tab')
        expect(await focusIn(page, each.window), 'Tab with the mouse held outside').toBe(true)
        await page.mouse.up()
        await expect(page.getByTestId(each.window)).toHaveCount(0)
        await expect(page.getByRole('button', { name: each.back, exact: true })).toBeFocused()
      })
  })

  test(`${each.name}: while its answer is carried out, and after a refusal, the focus is in the window`, async ({ session, request }) => {
    const made = await seed(request)
    let refuse = () => {}
    const waiting = new Promise<void>((done) => { refuse = done })
    await session
      .visit(each.url(made))
      .step('its answer is sent, and waits', async ({ page }) => {
        await page.route(each.asks.url, async (route) => {
          if (route.request().method() !== each.asks.method) return route.fallback()
          await waiting
          await route.fulfill({ status: 409, json: { error: { message: 'Not now.' } } })
        })
        await each.open(page)
        const sent = page.waitForRequest((ask) => ask.method() === each.asks.method && each.asks.url.test(ask.url()))
        await each.answer(page)
        await sent
      })
      .step('Tab stays in the window, and Escape does not close it', async ({ page }) => {
        for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Escape', 'Tab']) {
          await page.keyboard.press(key)
          expect(await focusIn(page, each.window), key).toBe(true)
        }
      })
      .step('refused, the window says so and has the focus; Escape gives it back to what opened it', async ({ page }) => {
        refuse()
        await expect(page.getByTestId(each.window).getByRole('alert')).toBeVisible()
        expect(await focusIn(page, each.window)).toBe(true)
        await page.keyboard.press('Tab')
        expect(await focusIn(page, each.window)).toBe(true)
        // The window can be left again a moment after it says why.
        await expect(async () => {
          await page.keyboard.press('Escape')
          await expect(page.getByTestId(each.window)).toHaveCount(0, { timeout: 200 })
        }).toPass({ timeout: 5000 })
        await expect(page.getByRole('button', { name: each.back, exact: true })).toBeFocused()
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

for (const [answer, words] of [['exit-undo', 'Undo all'], ['exit-show', 'Show them']] as const) {
  test(`Exit Act as: Enter pressed twice on ${words} does not exit before the result is shown`, async ({ session }) => {
    let show = () => {}
    const waiting = new Promise<void>((done) => { show = done })
    const exits: string[] = []
    await session
      .visit('/featherbase/admin/all-tables')
      .step('Enter, twice', async ({ page }) => {
        page.on('request', (ask) => { if (ask.url().includes('/api/view_as/exit')) exits.push(ask.url()) })
        await openExit(page, async (route) => {
          await waiting
          await route.fulfill({ json: route.request().method() === 'POST' ? { retired: 0, restored: 1, skipped: [], already_undone: false } : SESSION })
        })
        await page.getByTestId(answer).focus()
        await page.keyboard.press('Enter')
        await page.keyboard.press('Enter')
        await expect(page.getByTestId('exit-keep')).toBeDisabled()
        await expect(page.getByTestId('exit-act-as')).toBeFocused()
      })
      .step('the result is shown, and another Enter still does not exit', async ({ page }) => {
        show()
        await expect(page.getByTestId('act-change')).toBeVisible()
        await expect(page.getByTestId('exit-keep')).toBeEnabled()
        await page.keyboard.press('Enter')
        expect(exits).toEqual([])
      })
  })
}
