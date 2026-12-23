import { test, expect, adminAuth, loginAs, tokenFor, bearer, type Page } from '../e2e/fixtures'
import { PAGE_STARTER } from 'shared'
import { readFileSync, mkdirSync } from 'node:fs'

// Independent verifier for #1757. Made-up data: a shop planning reorders.
const VERIFY = '/tmp/claude-0/s/012458852923/scratchpad/verify'
const CODE = readFileSync('/tmp/claude-0/s/012458852923/scratchpad/built/shop_planning/src/pages/reorder-plan.tsx', 'utf8')
const A = '/featherbase/app/shop_planning'
const B = '/featherbase/app/stock_room'
const MEENA = { email: 'meena@example.com', pwd: 'Meena-reads-1!' }

test.beforeEach(async ({ page }) => { page.setDefaultTimeout(15000) })

let shots = 0
const shot = async (page: Page, name: string) => {
  shots += 1
  await page.screenshot({ path: `test-results/verify-${String(shots).padStart(2, '0')}-${name}.png` })
}
/** One check: logged, and a failure does not stop the ones after it. */
async function check(page: Page, id: string, what: string, run: () => Promise<unknown>) {
  try {
    const got = await run()
    console.log(`CHECK ${id} PASS ${what}${got === undefined ? '' : ` :: ${String(got)}`}`)
  } catch (error) {
    console.log(`CHECK ${id} FAIL ${what} :: ${String((error as Error).message).split('\n').slice(0, 4).join(' | ')}`)
    await shot(page, `FAIL-${id}`).catch(() => {})
  }
}
const SHORT = { timeout: 8000 }
const switcher = (page: Page) => page.getByRole('button', { name: /^Switch application/ }).first()
const nav = (page: Page) => page.getByTestId('made-app-nav')
const build = (page: Page) => page.getByTestId('made-app-build')
const frame = (page: Page) => page.frameLocator('[data-testid="page-frame"]')

test('1 2 3 7: a new app, a page, a Table, a row', async ({ page, session, request }) => {
  test.setTimeout(240_000)
  const headers = await adminAuth(request)
  await session.visit('/featherbase/admin')
  await switcher(page).click()
  await shot(page, 'switcher-admin')
  await check(page, '1a', 'switcher lists New App', async () => {
    await expect(page.getByTestId('app-switcher-new')).toBeVisible(SHORT)
    return await page.getByTestId('app-switcher-menu').innerText()
  })
  await page.getByTestId('app-switcher-new').click()
  await shot(page, 'new-app-form')
  await check(page, '1b', 'asks for a title', async () => {
    await expect(page.getByRole('textbox', { name: 'Title' })).toBeVisible(SHORT)
    return `url ${page.url()} | make disabled when empty: ${await page.getByRole('button', { name: 'Make App' }).isDisabled()}`
  })
  await page.getByRole('textbox', { name: 'Title' }).fill('Shop Planning')
  await shot(page, 'new-app-filled')
  await page.getByRole('button', { name: 'Make App' }).click()
  await check(page, '1c', 'opens the workspace', async () => {
    await expect(page).toHaveURL(new RegExp(`${A}$`), SHORT)
    await expect(page.getByTestId('made-app-start')).toBeVisible(SHORT)
    await expect(nav(page)).toBeVisible(SHORT)
    for (const label of ['New Page', 'New Table', 'Import From Excel Or CSV']) await expect(page.getByTestId('made-app-start').getByRole('button', { name: new RegExp(label) })).toBeVisible(SHORT)
    return `start: ${(await page.getByTestId('made-app-start').innerText()).replace(/\n/g, ' / ')} || header: ${(await page.locator('header').first().innerText()).replace(/\n/g, ' / ')} || build: ${(await build(page).innerText()).replace(/\n/g, ' / ')} || title: ${await page.title()}`
  })
  await shot(page, 'app-start')
  await check(page, '1d', 'admin sidebar is not shown in the app', async () => {
    return `settings links: ${await page.getByTestId('settings-link').count()} | sidebar-new: ${await page.getByTestId('sidebar-new').count()} | aside text: ${(await page.locator('aside, nav').allInnerTexts()).join(' # ').replace(/\n/g, ' / ').slice(0, 400)}`
  })
  // Reload on the empty app's address.
  await page.reload()
  await check(page, 'x-reload-root', 'reload on the app address keeps the app', async () => {
    await expect(page.getByTestId('made-app-start')).toBeVisible(SHORT)
    await expect(page).toHaveURL(new RegExp(`${A}$`))
  })

  // 2: a page, from the first screen's card.
  await page.getByTestId('made-app-start').getByRole('button', { name: /New Page/ }).click()
  await shot(page, 'new-page-dialog')
  await page.getByRole('dialog', { name: 'New Page' }).getByRole('textbox', { name: 'Title' }).fill('Reorder Plan')
  await page.getByRole('button', { name: 'Make Page' }).click()
  await check(page, '2', 'page opens in the app, in the sidebar, as a draft', async () => {
    await expect(page).toHaveURL(new RegExp(`${A}/page/reorder-plan$`), SHORT)
    await expect(frame(page).getByRole('heading', { name: 'Reorder Plan' })).toBeVisible(SHORT)
    await expect(nav(page).getByRole('link', { name: /Reorder Plan/ })).toContainText('Draft', SHORT)
    return `nav: ${(await nav(page).innerText()).replace(/\n/g, ' / ')} | draft bar: ${await page.getByTestId('page-draft-bar').innerText().catch(() => 'none')}`
  })
  await shot(page, 'page-draft')

  // 3: a Table with the builder.
  await build(page).getByRole('link', { name: 'New Table' }).click()
  await check(page, '3a', 'Table builder opens inside the app', async () => {
    await expect(page).toHaveURL(new RegExp(`${A}/new-table$`), SHORT)
    await expect(page.getByTestId('dt-name')).toBeVisible(SHORT)
    await expect(nav(page)).toBeVisible()
    return `module prefilled: ${await page.getByTestId('dt-module').inputValue().catch(() => '?')}`
  })
  await shot(page, 'table-builder')
  await page.getByTestId('dt-name').fill('Reorder Line')
  await page.getByPlaceholder('e.g. Date of Birth').first().fill('Item')
  await shot(page, 'table-builder-filled')
  await page.getByTestId('dt-create').click()
  await check(page, '3b', 'Table lands in the sidebar and opens as the list in the app', async () => {
    await expect(page).toHaveURL(new RegExp(`${A}/table/reorder-line`), SHORT)
    await expect(nav(page).getByRole('link', { name: 'Reorder Line' })).toBeVisible(SHORT)
    await expect(page.getByTestId('list-new')).toBeVisible(SHORT)
    return page.url()
  })
  await shot(page, 'table-list-empty')

  // 7: rows.
  for (const item of ['Notebook A5', 'Gel Pen Blue']) {
    await page.goto(`${A}/table/reorder-line`)
    await page.getByTestId('list-new').click()
    await page.getByLabel('Item').fill(item)
    await page.getByRole('button', { name: /^Save/ }).first().click()
    await expect(page).toHaveURL(new RegExp(`${A}/table/reorder-line/row/`), { timeout: 15000 })
  }
  await shot(page, 'row-after-save')
  await nav(page).getByRole('link', { name: 'Reorder Line' }).click()
  await expect(page.getByRole('row', { name: /Notebook A5/ })).toBeVisible()
  await shot(page, 'table-list-rows')
  await check(page, '12a', 'rows in the app list are links', async () => {
    const row = page.getByRole('row', { name: /Notebook A5/ })
    const links = await row.getByRole('link').evaluateAll((all) => all.map((a) => `${a.textContent}→${a.getAttribute('href')}`))
    if (!links.length) throw new Error('no link in the row')
    return links.join(' ; ')
  })
  await page.getByRole('row', { name: /Notebook A5/ }).getByRole('link').first().click()
  await check(page, '7', 'opening a row keeps sidebar and top bar', async () => {
    await expect(page).toHaveURL(new RegExp(`${A}/table/reorder-line/row/`), SHORT)
    await expect(nav(page)).toBeVisible()
    await expect(switcher(page)).toBeVisible()
    await expect(page.getByLabel('Item')).toHaveValue('Notebook A5', SHORT)
    return page.url()
  })
  await shot(page, 'row-open')
  const rowUrl = page.url()
  await page.reload()
  await check(page, 'x-reload-row', 'reload on a row address stays in the app', async () => {
    await expect(nav(page).getByRole('link', { name: 'Reorder Line' })).toBeVisible(SHORT)
    await expect(page.getByLabel('Item')).toHaveValue('Notebook A5', SHORT)
    expect(page.url()).toBe(rowUrl)
  })
  await page.goBack()
  await check(page, 'x-back', 'back from a row returns to the list, in the app', async () => {
    await expect(page).toHaveURL(new RegExp(`${A}/table/reorder-line`), SHORT)
    await expect(page.getByRole('row', { name: /Notebook A5/ })).toBeVisible(SHORT)
    await expect(nav(page)).toBeVisible()
    return page.url()
  })
  await page.goForward()
  await check(page, 'x-forward', 'forward goes to the row again', async () => {
    await expect(page).toHaveURL(rowUrl, SHORT)
    await expect(nav(page)).toBeVisible()
  })
  // Links on the row form (breadcrumbs and the like) stay in the app?
  await check(page, 'x-row-hrefs', 'no link on the row screen leaves the app for the Admin', async () => {
    const hrefs = await page.locator('a[href]').evaluateAll((all) => all.map((a) => `${(a.textContent ?? '').trim().slice(0, 30)}→${a.getAttribute('href')}`))
    const out = hrefs.filter((each) => /→\/featherbase\/admin/.test(each))
    if (out.length) throw new Error(`leave the app: ${out.join(' ; ')}`)
    return `${hrefs.length} links`
  })
  // The app root now goes to its first item.
  await page.goto(A)
  await check(page, 'x-root-first', 'the app address opens its first item', async () => {
    await expect(page).toHaveURL(new RegExp(`${A}/page/reorder-plan$`), SHORT)
    return page.url()
  })
  await page.goto('/featherbase/app/no_such_app')
  await page.waitForTimeout(1500)
  await shot(page, 'no-such-app')
  console.log('NOTE no_such_app main text:', (await page.locator('main').first().innerText().catch(() => '?')).replace(/\n/g, ' / ').slice(0, 300), '| nav count', await nav(page).count())
  // A second app of the same title.
  await page.goto('/featherbase/admin/new-app').catch(() => {})
  await page.waitForTimeout(800)
  console.log('NOTE new-app url', page.url())
  if (await page.getByRole('textbox', { name: 'Title' }).count()) {
    await page.getByRole('textbox', { name: 'Title' }).fill('Shop Planning')
    await page.getByRole('button', { name: 'Make App' }).click()
    await page.waitForTimeout(1500)
    await shot(page, 'duplicate-app')
    console.log('NOTE duplicate app:', page.url(), '|', (await page.getByTestId('new-app').innerText().catch(() => 'gone')).replace(/\n/g, ' / '))
  }
  console.log('NOTE apps', JSON.stringify((await (await request.get('/api/table/App', { headers })).json()).data?.map((a: { row_id: string }) => a.row_id)))
})

test('8 12: the page code is edited in the browser', async ({ page, session }) => {
  test.setTimeout(180_000)
  await session.visit(`${A}/page/reorder-plan`)
  await page.getByRole('button', { name: 'Edit Code' }).click()
  const code = page.getByRole('textbox', { name: "The page's code" })
  const before = await code.inputValue()
  await shot(page, 'edit-code-open')
  await code.fill(CODE.replace("'Reorder Line')", "'Reorder Lines')"))
  await page.getByRole('button', { name: 'Save Draft' }).click()
  await check(page, '8a', 'a wrong Table is refused with its line', async () => {
    await expect(page.getByTestId('page-code-mistakes')).toBeVisible(SHORT)
    return await page.getByTestId('page-code-mistakes').innerText()
  })
  await shot(page, 'edit-code-mistake')
  // A syntax mistake too.
  await code.fill(CODE.replace('</>', '</div>'))
  await page.getByRole('button', { name: 'Save Draft' }).click()
  await check(page, '8b', 'a syntax mistake is refused with its line', async () => {
    await expect(page.getByTestId('page-code-mistakes')).toContainText(/[Ll]ine \d+/, SHORT)
    return await page.getByTestId('page-code-mistakes').innerText()
  })
  await shot(page, 'edit-code-syntax')
  // Nothing saved: cancel, reload, the code is what it was.
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.reload()
  await check(page, '8c', 'nothing was saved by the refused saves', async () => {
    await expect(frame(page).getByText('This page is empty so far.')).toBeVisible(SHORT)
    await page.getByRole('button', { name: 'Edit Code' }).click()
    expect(await code.inputValue()).toBe(before)
  })
  await code.fill(CODE)
  await page.getByRole('button', { name: 'Save Draft' }).click()
  await check(page, '8d', 'a good save redraws at once, no reload', async () => {
    await expect(frame(page).getByText('2 lines to reorder')).toBeVisible(SHORT)
    await expect(frame(page).getByRole('row', { name: /Notebook A5/ })).toBeVisible(SHORT)
    await expect(page.getByRole('dialog', { name: 'Edit Code' })).toHaveCount(0)
  })
  await shot(page, 'page-redrawn')
  await page.waitForTimeout(3000)
  await shot(page, 'page-list-after-wait')
  await check(page, '12b', 'rows on the runtime page list are links, opening in the app', async () => {
    const row = frame(page).getByRole('row', { name: /Notebook A5/ })
    await expect(row.getByRole('link').first()).toBeVisible(SHORT)
    const links = await row.getByRole('link').evaluateAll((all) => all.map((a) => `${a.textContent}→${a.getAttribute('href')}`))
    await row.getByRole('link').first().click()
    await expect(page).toHaveURL(new RegExp(`${A}/table/reorder-line/row/`), SHORT)
    await expect(nav(page)).toBeVisible()
    return links.join(' ; ')
  })
  await shot(page, 'row-from-page')
  await check(page, 'x-back-page', 'back from the row returns to the page in the app', async () => {
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`${A}/page/reorder-plan`), SHORT)
    await expect(frame(page).getByText('2 lines to reorder')).toBeVisible(SHORT)
  })
  // Links whose href names the Admin: does a click stay in the app?
  await page.goto(`${A}/table/reorder-line/row/1`)
  await check(page, 'x-click-person', 'clicking Administrator on a row stays in the app', async () => {
    await page.locator('main').getByRole('link', { name: 'Administrator' }).first().click()
    await page.waitForTimeout(1500)
    await shot(page, 'person-from-row')
    if (!page.url().includes(A)) throw new Error(`left the app: ${page.url()}`)
    return `${page.url()} | nav: ${await nav(page).count()}`
  })
  await check(page, 'x-click-recent', 'clicking a Recently Opened item stays in the app', async () => {
    await page.getByRole('link', { name: /Gel Pen Blue/ }).first().click()
    await page.waitForTimeout(1500)
    if (!page.url().includes(A)) throw new Error(`left the app: ${page.url()}`)
    return page.url()
  })
  await check(page, 'x-search', 'Search or Command opens a Table inside the app', async () => {
    await page.getByText('Search or Command').first().click()
    await page.keyboard.type('Reorder Line')
    await page.waitForTimeout(1500)
    await shot(page, 'palette')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1500)
    if (!page.url().includes(A)) throw new Error(`left the app: ${page.url()}`)
    return page.url()
  })
  await page.goto(`${A}/page/reorder-plan`)
  // Edit Code: does clicking outside or Escape lose typed text?
  await page.getByRole('button', { name: 'Edit Code' }).click()
  await code.fill(`${CODE}\n// typed`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  console.log('NOTE Escape in Edit Code with unsaved text: dialog count', await page.getByRole('dialog', { name: 'Edit Code' }).count())
  if (await page.getByRole('dialog', { name: 'Edit Code' }).count()) await page.getByRole('button', { name: 'Cancel' }).click()
})

test('4 5 6: import, existing, arrange', async ({ page, session, request }) => {
  test.setTimeout(240_000)
  const headers = await adminAuth(request)
  const send = async (path: string, data: unknown) => {
    const answer = await request.post(path, { headers, data })
    expect(answer.ok(), await answer.text()).toBe(true)
    return answer.json()
  }
  await send('/api/table_def', {
    name: 'Task', module: 'To Do', title_column: 'title',
    columns: [
      { column_name: 'title', label: 'Title', column_type: 'Data', reqd: true, in_list_view: true },
      { column_name: 'status', label: 'Status', column_type: 'Choice', choices: 'Open\nDone' },
      { column_name: 'assigned_to', label: 'Assigned To', column_type: 'Reference', reference_table: 'Person', in_list_view: true },
      { column_name: 'due_on', label: 'Due On', column_type: 'Date' },
    ],
  })
  await send('/api/table/Page', { row_id: 'stock-notes', title: 'Stock Notes', module: 'To Do', draft_source: "import { PageHeader } from '@featherbase/ui-kit'\nexport default function StockNotes() {\n  return <PageHeader title=\"Stock Notes\" />\n}\n" })

  await session.visit('/featherbase/admin')
  await switcher(page).click()
  await page.getByTestId('app-switcher-new').click()
  await page.getByRole('textbox', { name: 'Title' }).fill('Stock Room')
  await page.getByRole('button', { name: 'Make App' }).click()
  await expect(page).toHaveURL(new RegExp(`${B}$`))

  // 4: import.
  await build(page).getByRole('link', { name: 'Import From Excel Or CSV' }).click()
  await check(page, '4a', 'import opens inside the app', async () => {
    await expect(page).toHaveURL(new RegExp(`${B}/import`), SHORT)
    await expect(page.getByTestId('import-wizard')).toBeVisible(SHORT)
    await expect(nav(page)).toBeVisible()
  })
  await shot(page, 'import-open')
  await page.getByTestId('iw-file-input').setInputFiles({ name: 'Suppliers.csv', mimeType: 'text/csv', buffer: Buffer.from('Supplier,City,Lead Days\nPaper Mill Traders,Madurai,4\nInk And Nib Co,Salem,7\nBinder House,Erode,3\n') })
  await check(page, '4b', 'the file is read and a new Table is proposed', async () => {
    await expect(page.getByTestId('iw-new-name-0')).toBeVisible({ timeout: 15000 })
    return `name ${await page.getByTestId('iw-new-name-0').inputValue()}`
  })
  await shot(page, 'import-plan')
  await page.getByTestId('iw-new-name-0').fill('Supplier')
  await page.getByTestId('iw-import').click()
  await check(page, '4c', 'the imported Table is in the sidebar and opens in the app with its rows', async () => {
    await expect(nav(page).getByRole('link', { name: 'Supplier' })).toBeVisible({ timeout: 20000 })
    await page.waitForTimeout(1500)
    await shot(page, 'import-done')
    const where = page.url()
    await nav(page).getByRole('link', { name: 'Supplier' }).click()
    await expect(page).toHaveURL(new RegExp(`${B}/table/supplier`), SHORT)
    await expect(page.getByRole('row', { name: /Paper Mill Traders/ })).toBeVisible(SHORT)
    return `after import at ${where}`
  })
  await shot(page, 'import-list')

  // 5: existing.
  await build(page).getByRole('button', { name: 'Existing Page Or Table' }).or(build(page).getByRole('link', { name: 'Existing Page Or Table' })).first().click()
  const existing = page.getByRole('dialog', { name: 'Existing Page Or Table' })
  await check(page, '5a', 'lists pages and Tables not in the sidebar', async () => {
    await expect(existing).toBeVisible(SHORT)
    await expect(existing.getByRole('button', { name: 'Add Task' })).toBeVisible(SHORT)
    const text = await existing.innerText()
    if (/\bSupplier\b/.test(text)) throw new Error('Supplier is listed though it is in the sidebar')
    return text.replace(/\n/g, ' / ').slice(0, 700)
  })
  await shot(page, 'existing')
  await existing.getByRole('searchbox').fill('task')
  await existing.getByRole('button', { name: 'Add Task' }).click()
  await existing.getByRole('searchbox').fill('stock')
  await shot(page, 'existing-search')
  await existing.getByRole('button', { name: 'Add Stock Notes' }).click()
  await existing.getByRole('searchbox').fill('')
  await check(page, '5b', 'choosing adds it, and it leaves the list', async () => {
    await expect(nav(page).getByRole('link', { name: 'Task' })).toBeVisible(SHORT)
    await expect(nav(page).getByRole('link', { name: /Stock Notes/ })).toBeVisible(SHORT)
    await expect(existing.getByRole('button', { name: 'Add Task' })).toHaveCount(0, SHORT)
    return (await nav(page).innerText()).replace(/\n/g, ' / ')
  })
  await shot(page, 'existing-added')
  await existing.getByRole('button', { name: 'Done' }).click()

  // 6: arrange.
  const openArrange = () => build(page).getByRole('button', { name: 'Arrange Sidebar' }).or(build(page).getByRole('link', { name: 'Arrange Sidebar' })).first().click()
  await openArrange()
  const arrange = page.getByRole('dialog', { name: 'Arrange Sidebar' })
  await shot(page, 'arrange-open')
  await arrange.getByRole('textbox', { name: 'Label of Supplier' }).fill('Our Suppliers')
  await arrange.getByRole('button', { name: 'Move Stock Notes up' }).click()
  await arrange.getByRole('button', { name: 'Move Stock Notes up' }).click()
  await arrange.getByRole('button', { name: 'Take Task off the sidebar' }).click()
  await shot(page, 'arrange-changed')
  await arrange.getByRole('button', { name: 'Save' }).click()
  await check(page, '6a', 'renamed, reordered, removed', async () => {
    await expect(arrange).toHaveCount(0, SHORT)
    const labels = (await nav(page).getByRole('link').allInnerTexts()).map((each) => each.replace(/\n/g, ' '))
    expect(labels.length).toBe(2)
    expect(labels[0]).toContain('Stock Notes')
    expect(labels[1]).toContain('Our Suppliers')
    return labels.join(' | ')
  })
  await shot(page, 'arrange-saved')
  await check(page, '6b', 'the removed Table and its definition still exist; nothing deleted', async () => {
    const task = await request.get('/api/table/Task:meta', { headers })
    expect(task.ok()).toBe(true)
    const notes = await request.get('/api/table/Page/stock-notes', { headers })
    expect(notes.ok()).toBe(true)
    await page.goto(`${B}/table/task`)
    await expect(page.getByTestId('list-new')).toBeVisible(SHORT)
  })
  await check(page, '6c', 'the renamed item still opens the Supplier list; reload keeps the arrangement', async () => {
    await page.reload()
    await nav(page).getByRole('link', { name: 'Our Suppliers' }).click()
    await expect(page.getByRole('row', { name: /Binder House/ })).toBeVisible(SHORT)
  })
  // Remove a page too, then put both back.
  await openArrange()
  await arrange.getByRole('button', { name: 'Take Stock Notes off the sidebar' }).click()
  await arrange.getByRole('button', { name: 'Save' }).click()
  await check(page, '6d', 'a removed page is not deleted and can be added again', async () => {
    await expect(nav(page).getByRole('link', { name: /Stock Notes/ })).toHaveCount(0, SHORT)
    expect((await request.get('/api/table/Page/stock-notes', { headers })).ok()).toBe(true)
    await build(page).getByRole('button', { name: 'Existing Page Or Table' }).or(build(page).getByRole('link', { name: 'Existing Page Or Table' })).first().click()
    await existing.getByRole('button', { name: 'Add Stock Notes' }).click()
    await existing.getByRole('button', { name: 'Add Task' }).click()
    await existing.getByRole('button', { name: 'Done' }).click()
    await expect(nav(page).getByRole('link', { name: /Stock Notes/ })).toBeVisible(SHORT)
    return (await nav(page).innerText()).replace(/\n/g, ' / ')
  })
  // Arrange: cancel discards, empty label.
  await openArrange()
  await arrange.getByRole('textbox', { name: 'Label of Our Suppliers' }).fill('')
  await arrange.getByRole('button', { name: 'Save' }).click()
  await page.waitForTimeout(1200)
  await shot(page, 'arrange-empty-label')
  console.log('NOTE empty label saved → nav:', (await nav(page).innerText()).replace(/\n/g, ' / '), '| dialog open:', await arrange.count(), await arrange.getByRole('alert').innerText().catch(() => ''))
  if (await arrange.count()) await arrange.getByRole('button', { name: 'Cancel' }).click()
})

test('9 12: the starter page draws', async ({ page, session, request }) => {
  test.setTimeout(180_000)
  const headers = await adminAuth(request)
  const me = (await (await request.get('/api/me', { headers })).json().catch(() => ({}))) as { id?: string; user?: string }
  const people = (await (await request.get('/api/table/Person', { headers })).json()) as { data: { row_id: string }[] }
  console.log('NOTE me', JSON.stringify(me).slice(0, 200), 'people', JSON.stringify(people.data?.slice(0, 3)))
  const person = me.id ?? people.data?.[0]?.row_id
  const today = new Date().toISOString().slice(0, 10)
  const far = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  for (const [title, due, who] of [['Order new price tags', today, person], ['Call the electrician', today, undefined], ['Count the back shelf', far, undefined]] as const) {
    const made = await request.post('/api/table/Task', { headers, data: { title, status: 'Open', due_on: due, ...(who && { assigned_to: who }) } })
    expect(made.ok(), await made.text()).toBe(true)
  }
  await session.visit(B)
  await build(page).getByRole('button', { name: 'New Page' }).or(build(page).getByRole('link', { name: 'New Page' })).first().click()
  await page.getByRole('dialog', { name: 'New Page' }).getByRole('textbox', { name: 'Title' }).fill('To Do')
  await page.getByRole('button', { name: 'Make Page' }).click()
  await expect(page).toHaveURL(new RegExp(`${B}/page/to-do$`))
  await page.getByRole('button', { name: 'Edit Code' }).click()
  await page.getByRole('textbox', { name: "The page's code" }).fill(PAGE_STARTER)
  await page.getByRole('button', { name: 'Save Draft' }).click()
  const drawn = frame(page)
  await check(page, '9a', 'the starter saves and draws', async () => {
    await expect(drawn.getByRole('heading', { name: 'To Do' })).toBeVisible(SHORT)
    await expect(drawn.getByRole('row', { name: /Order new price tags/ })).toBeVisible(SHORT)
    return await page.getByTestId('page-code-mistakes').innerText().catch(() => 'no mistakes')
  })
  await shot(page, 'starter')
  await check(page, '9b', 'the list is without the pieces taken off', async () => {
    const boxes = await drawn.getByRole('checkbox').count()
    const text = (await drawn.locator('body').innerText()).replace(/\n/g, ' / ')
    if (boxes) throw new Error(`${boxes} checkboxes (bulk) drawn`)
    if (/Add Filter|Saved Views|Filter/i.test(text)) throw new Error(`filters drawn: ${text.slice(0, 300)}`)
    return text.slice(0, 600)
  })
  await check(page, '9c', 'the extra column', async () => {
    await expect(drawn.getByRole('columnheader', { name: 'Days Left' })).toBeVisible(SHORT)
    const heads = await drawn.getByRole('columnheader').allInnerTexts()
    const far30 = await drawn.getByRole('row', { name: /Count the back shelf/ }).innerText()
    if (!/30/.test(far30)) throw new Error(`no 30 in: ${far30}`)
    return `${heads.join(' | ')} || ${far30.replace(/\s+/g, ' ')}`
  })
  await check(page, '9d', 'the count', async () => {
    await expect(drawn.locator('#week')).toHaveText('2', SHORT)
  })
  await check(page, '12c', 'the person and the row on the page list are links', async () => {
    const links = await drawn.getByRole('row', { name: /Order new price tags/ }).getByRole('link').evaluateAll((all) => all.map((a) => `${a.textContent}→${a.getAttribute('href')}`))
    if (links.length < 2) throw new Error(`links: ${links.join(' ; ') || 'none'} | row: ${(await drawn.getByRole('row', { name: /Order new price tags/ }).innerText()).replace(/\s+/g, ' ')}`)
    return links.join(' ; ')
  })
  await check(page, '9e', 'the row button saves', async () => {
    await drawn.getByRole('row', { name: /Call the electrician/ }).getByRole('button', { name: 'Mark Done' }).click()
    await expect(drawn.getByRole('row', { name: /Call the electrician/ })).toHaveCount(0, SHORT)
    await expect(drawn.locator('#week')).toHaveText('1', SHORT)
    const rows = (await (await request.get(`/api/table/Task?filters=${encodeURIComponent(JSON.stringify([['title', '=', 'Call the electrician']]))}&columns=${encodeURIComponent(JSON.stringify(['status']))}`, { headers })).json()) as { data: { status?: string }[] }
    return `server: ${JSON.stringify(rows.data)}`
  })
  await check(page, '9f', 'the form adds a row', async () => {
    await drawn.getByLabel('Title').fill('Restock Notebook A5')
    await drawn.getByLabel('Due On').fill(today).catch(async () => { await drawn.getByLabel('Due On').click(); await page.keyboard.type(today) })
    await shot(page, 'starter-form-filled')
    await drawn.getByRole('button', { name: 'Add Task' }).click()
    await expect(drawn.getByRole('row', { name: /Restock Notebook A5/ })).toBeVisible(SHORT)
    await expect(drawn.locator('#week')).toHaveText('2', SHORT)
  })
  await shot(page, 'starter-after')
  await check(page, '9g', 'Only Mine narrows the list and is kept in the address', async () => {
    await drawn.getByRole('button', { name: 'Only Mine' }).click()
    await expect(drawn.getByRole('row', { name: /Count the back shelf/ })).toHaveCount(0, SHORT)
    const url = page.url()
    await page.reload()
    await expect(drawn.getByRole('button', { name: 'Everyone' })).toBeVisible(SHORT)
    return `${url} | rows: ${(await drawn.getByRole('row').allInnerTexts()).map((r) => r.replace(/\s+/g, ' ')).join(' # ')}`
  })
  await shot(page, 'starter-mine')
  await check(page, '12d', 'the person link from the page opens the person, in the app', async () => {
    const row = drawn.getByRole('row', { name: /Order new price tags/ })
    const links = row.getByRole('link')
    const n = await links.count()
    await links.nth(n - 1).click()
    await page.waitForTimeout(1500)
    await shot(page, 'person-from-page')
    return `${page.url()} | nav shown: ${await nav(page).count()}`
  })
  // The same Table in the Admin's own list inside the app.
  await page.goto(`${B}/table/task`)
  await expect(page.getByRole('row', { name: /Order new price tags/ })).toBeVisible()
  await shot(page, 'task-list-in-app')
  await check(page, '12e', 'the person on the Admin list inside the app is a link that stays in the app', async () => {
    const links = await page.getByRole('row', { name: /Order new price tags/ }).getByRole('link').evaluateAll((all) => all.map((a) => `${a.textContent}→${a.getAttribute('href')}`))
    if (links.length < 2) throw new Error(`links: ${links.join(' ; ')}`)
    const out = links.filter((each) => /→\/featherbase\/admin/.test(each))
    if (out.length) throw new Error(`leave the app: ${out.join(' ; ')}`)
    return links.join(' ; ')
  })
})

test('11: someone who may not build', async ({ page, session, request, browser, baseURL }) => {
  test.setTimeout(240_000)
  const headers = await adminAuth(request)
  const post = async (path: string, data: unknown) => {
    const answer = await request.post(path, { headers, data })
    if (!answer.ok()) throw new Error(`${path}: ${answer.status()} ${await answer.text()}`)
    return answer.json()
  }
  await post('/api/save_row', { table: 'Role', row: { row_id: 'Shop Reader' } })
  for (const table of ['Person', 'Task', 'Supplier']) await post('/api/save_row', { table: 'Permission', row: { ref_table: table, role: 'Shop Reader', operation: 'read' } })
  const made = (await post('/api/save_row', { table: 'Person', row: { email: MEENA.email, full_name: 'Meena Reader', enabled: true } }).catch(() => post('/api/save_row', { table: 'Person', row: { email: MEENA.email, enabled: true } }))) as { row_id: string }
  const doc = (await (await request.get(`/api/table/Person/${encodeURIComponent(made.row_id)}`, { headers })).json()) as { updated_at: string }
  await post('/api/save_row', { table: 'Person', row: { row_id: made.row_id, updated_at: doc.updated_at, roles: [{ role: 'Shop Reader' }] } })
  await post('/api/set_password', { user: made.row_id, password: MEENA.pwd })
  const meena = bearer(await tokenFor(request, MEENA.email, MEENA.pwd))

  // Publish To Do in Stock Room as the builder; Stock Notes stays a draft.
  await session.visit(`${B}/page/to-do`)
  await page.getByRole('button', { name: 'Publish' }).click()
  await check(page, '11-pre', 'builder publishes To Do; the Draft mark goes', async () => {
    await expect(nav(page).getByRole('link', { name: /To Do/ })).not.toContainText('Draft', SHORT)
    return (await nav(page).innerText()).replace(/\n/g, ' / ')
  })
  await shot(page, 'published')

  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } })
  const hers = await context.newPage()
  await hers.goto('/login')
  await hers.fill('input[name=email]', MEENA.email)
  await hers.fill('input[name=password]', MEENA.pwd)
  await hers.click('button[type=submit]')
  await hers.waitForTimeout(3000)
  console.log('NOTE non-builder lands at', hers.url())
  await shot(hers, 'reader-landing')
  const openSwitcher = async () => {
    await hers.goto('/featherbase/admin')
    await hers.waitForTimeout(1500)
    if (!(await switcher(hers).count())) return 'NO SWITCHER'
    await switcher(hers).click()
    return (await hers.getByTestId('app-switcher-menu').innerText()).replace(/\n/g, ' / ')
  }
  await check(hers, '11a', 'an app not open to everyone is not in her switcher, nor reachable', async () => {
    const menu = await openSwitcher()
    await shot(hers, 'reader-switcher-closed')
    if (/Stock Room|Shop Planning|New App/.test(menu)) throw new Error(`menu: ${menu}`)
    const catalog = await (await request.get('/api/app_catalog', { headers: meena })).json()
    const direct = await request.get('/api/made_apps/stock_room', { headers: meena })
    await hers.goto(B)
    await hers.waitForTimeout(1500)
    await shot(hers, 'reader-closed-app-address')
    return `menu: ${menu} | catalog: ${JSON.stringify(catalog).slice(0, 300)} | GET made_apps/stock_room: ${direct.status()} | at address: ${(await hers.locator('main').first().innerText().catch(() => '?')).replace(/\n/g, ' / ').slice(0, 200)}`
  })

  // The builder opens it to everyone.
  await build(page).getByRole('button', { name: 'Arrange Sidebar' }).or(build(page).getByRole('link', { name: 'Arrange Sidebar' })).first().click()
  const arrange = page.getByRole('dialog', { name: 'Arrange Sidebar' })
  await arrange.getByRole('checkbox', { name: /Open to everyone/ }).check()
  await shot(page, 'open-to-everyone')
  await arrange.getByRole('button', { name: 'Save' }).click()
  await expect(arrange).toHaveCount(0)

  await check(hers, '11b', 'open to everyone: in her switcher, Shop Planning still not', async () => {
    const menu = await openSwitcher()
    await shot(hers, 'reader-switcher-open')
    if (!/Stock Room/.test(menu)) throw new Error(`menu: ${menu}`)
    if (/Shop Planning|New App/.test(menu)) throw new Error(`menu shows more: ${menu}`)
    return menu
  })
  await check(hers, '11c', 'she opens it: no Build rows, only published pages and Tables she may read', async () => {
    await hers.getByTestId('app-switcher-item').filter({ hasText: 'Stock Room' }).click()
    await expect(hers).toHaveURL(new RegExp(B), SHORT)
    await expect(nav(hers)).toBeVisible(SHORT)
    await hers.waitForTimeout(1500)
    await shot(hers, 'reader-in-app')
    const text = (await nav(hers).innerText()).replace(/\n/g, ' / ')
    const whole = await hers.locator('body').innerText()
    for (const word of ['New Page', 'New Table', 'Import From', 'Existing Page', 'Arrange Sidebar', 'Save As Code', 'Edit Code', 'Stock Notes']) if (whole.includes(word)) throw new Error(`she sees "${word}"`)
    if (await hers.getByTestId('made-app-build').count()) throw new Error('Build section drawn')
    if (!/To Do/.test(text)) throw new Error(`no To Do: ${text}`)
    return `${hers.url()} | nav: ${text}`
  })
  await check(hers, '11d', 'the published page draws for her, without builder controls', async () => {
    await nav(hers).getByRole('link', { name: /To Do/ }).click()
    await expect(frame(hers).getByRole('heading', { name: 'To Do' })).toBeVisible(SHORT)
    await hers.waitForTimeout(1500)
    await shot(hers, 'reader-page')
    if (await hers.getByRole('button', { name: /Edit Code|Publish/ }).count()) throw new Error('builder buttons shown')
    const rowText = (await frame(hers).getByRole('row').allInnerTexts()).map((r) => r.replace(/\s+/g, ' ')).join(' # ')
    const links = await frame(hers).getByRole('row', { name: /Order new price tags/ }).getByRole('link').evaluateAll((all) => all.map((a) => `${a.textContent}→${a.getAttribute('href')}`))
    return `rows: ${rowText.slice(0, 400)} | links: ${links.join(' ; ')}`
  })
  await check(hers, '11e', 'a draft page and the builder screens by address are refused to her', async () => {
    const out: string[] = []
    for (const path of [`${B}/page/stock-notes`, `${B}/save-as-code`, `${B}/new-table`, `${A}`, `${A}/page/reorder-plan`]) {
      await hers.goto(path)
      await hers.waitForTimeout(1800)
      await shot(hers, `reader-${path.split('/').slice(-1)[0]}`)
      out.push(`${path} → ${hers.url().replace(baseURL ?? '', '')}: ${(await hers.locator('main').first().innerText().catch(() => '?')).replace(/\n/g, ' / ').slice(0, 160)} [frame headings: ${await frame(hers).getByRole('heading').allInnerTexts().catch(() => [])}]`)
    }
    const api = [
      `page stock-notes ${(await request.get('/api/table/Page/stock-notes', { headers: meena })).status()}`,
      `pages/stock-notes ${(await request.get('/api/pages/stock-notes', { headers: meena })).status()}`,
      `code ${(await request.get('/api/made_apps/stock_room/code', { headers: meena })).status()}`,
      `zip ${(await request.get('/api/made_apps/stock_room/code.zip', { headers: meena })).status()}`,
      `addable ${(await request.get('/api/made_apps/stock_room/addable', { headers: meena })).status()}`,
      `shop_planning ${(await request.get('/api/made_apps/shop_planning', { headers: meena })).status()}`,
      `patch App ${(await request.patch('/api/table/App/stock_room', { headers: meena, data: { title: 'Hers' } })).status()}`,
      `made_apps/stock_room ${JSON.stringify(await (await request.get('/api/made_apps/stock_room', { headers: meena })).json())}`,
    ]
    return `${out.join(' || ')} ||| API: ${api.join(' ; ')}`
  })
  await context.close()
})

test('10 12: save as code, install, the installed app', async ({ page, session, request }) => {
  test.setTimeout(240_000)
  const headers = await adminAuth(request)
  mkdirSync(VERIFY, { recursive: true })
  await session.visit(`${A}/page/reorder-plan`)
  await build(page).getByRole('link', { name: 'Save As Code' }).click()
  await check(page, '10a', 'Save As Code shows the folder', async () => {
    await expect(page).toHaveURL(new RegExp(`${A}/save-as-code`), SHORT)
    await expect(page.getByTestId('code-file')).toBeVisible(SHORT)
    await expect(nav(page)).toBeVisible()
    return `files: ${(await page.getByRole('list', { name: 'Files' }).innerText()).replace(/\n/g, ' , ')} | notices: ${(await page.getByTestId('save-as-code').getByRole('status').allInnerTexts().catch(() => [])).join(' / ')}`
  })
  await shot(page, 'save-as-code')
  await check(page, '10b', 'the page file shown is the code typed in the editor', async () => {
    await page.getByRole('button', { name: 'src/pages/reorder-plan.tsx' }).click()
    await expect(page.getByTestId('code-file')).toHaveText(CODE, SHORT)
  })
  await shot(page, 'save-as-code-page')
  await check(page, '10c', 'Download Zip downloads shop_planning.zip', async () => {
    const download = page.waitForEvent('download', { timeout: 15000 })
    await page.getByRole('button', { name: 'Download Zip' }).click()
    const zip = await download
    await zip.saveAs(`${VERIFY}/shop_planning.zip`)
    return zip.suggestedFilename()
  })
  // Stock Room too, for a look at an app with more in it.
  await page.goto(`${B}/save-as-code`)
  await page.waitForTimeout(2500)
  await shot(page, 'save-as-code-stock-room')
  console.log('NOTE stock room save-as-code:', (await page.locator('main').first().innerText().catch(() => '?')).replace(/\n/g, ' / ').slice(0, 900))
  const other = page.waitForEvent('download', { timeout: 8000 }).catch(() => null)
  await page.getByRole('button', { name: 'Download Zip' }).click().catch(() => {})
  const otherZip = await other
  if (otherZip) await otherZip.saveAs(`${VERIFY}/stock_room.zip`)

  const before = await (await request.get('/api/app_catalog', { headers })).json()
  console.log('NOTE catalog before install', JSON.stringify(before).slice(0, 900))
  const installed = await request.post('/api/install_app', { headers, data: { name: 'shop_planning' } })
  console.log('NOTE install', installed.status(), (await installed.text()).slice(0, 500))
  await check(page, '10d', 'after install: in the switcher once', async () => {
    expect(installed.ok()).toBe(true)
    await page.goto('/featherbase/admin')
    await switcher(page).click()
    await shot(page, 'switcher-after-install')
    const items = await page.getByTestId('app-switcher-item').allInnerTexts()
    const n = items.filter((each) => /Shop Planning/.test(each)).length
    if (n !== 1) throw new Error(`Shop Planning ${n} times: ${items.join(' | ')}`)
    return items.map((each) => each.replace(/\n/g, ' ')).join(' | ')
  })
  await check(page, '10e', 'the switcher opens the installed app, with its rows', async () => {
    await page.getByTestId('app-switcher-item').filter({ hasText: 'Shop Planning' }).click()
    await expect(page).toHaveURL(/\/shop_planning\//, SHORT)
    await expect(page.getByRole('row', { name: /Notebook A5/ })).toBeVisible(SHORT)
    await expect(page.getByRole('row', { name: /Gel Pen Blue/ })).toBeVisible(SHORT)
    return page.url()
  })
  await page.waitForTimeout(2500)
  await shot(page, 'installed-table')
  await check(page, '12f', 'installed app: rows on the Table screen are links', async () => {
    const links = await page.getByRole('row', { name: /Notebook A5/ }).getByRole('link').evaluateAll((all) => all.map((a) => `${a.textContent}→${a.getAttribute('href')}`))
    if (!links.length) throw new Error(`no link: ${(await page.getByRole('row', { name: /Notebook A5/ }).innerText()).replace(/\s+/g, ' ')}`)
    return links.join(' ; ')
  })
  await check(page, '10f', 'installed app: the page draws', async () => {
    await page.getByRole('link', { name: 'Reorder Plan' }).click()
    await expect(page.getByRole('heading', { name: 'Reorder Plan' })).toBeVisible(SHORT)
    await expect(page.getByText('2 lines to reorder')).toBeVisible(SHORT)
    return page.url()
  })
  await page.waitForTimeout(3000)
  await shot(page, 'installed-page')
  await check(page, '12g', 'installed app: rows on its page are links that open', async () => {
    const row = page.getByRole('row', { name: /Notebook A5/ })
    const links = await row.getByRole('link').evaluateAll((all) => all.map((a) => `${a.textContent}→${a.getAttribute('href')}`))
    if (!links.length) throw new Error(`no link: ${(await row.innerText()).replace(/\s+/g, ' ')}`)
    await row.getByRole('link').first().click()
    await page.waitForTimeout(2000)
    await shot(page, 'installed-row')
    return `${links.join(' ; ')} → ${page.url()}`
  })
  // The made app's old address after install.
  await page.goto(A)
  await page.waitForTimeout(2500)
  await shot(page, 'made-address-after-install')
  console.log('NOTE made app address after install:', page.url(), '|', (await page.locator('body').innerText()).replace(/\n/g, ' / ').slice(0, 400))
  const after = await (await request.get('/api/app_catalog', { headers })).json()
  console.log('NOTE catalog after install', JSON.stringify(after).slice(0, 900))
})
