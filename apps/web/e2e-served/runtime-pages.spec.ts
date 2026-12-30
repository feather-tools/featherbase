import { test, expect, adminAuth } from '../e2e/fixtures'
import { PAGE_STARTER, rowHref } from 'shared'

// #1410: what only a real browser can witness: the frame loads the platform's
// modules, draws the page an agent starts from, and a changed page shows in
// the window that has it open.

test('the page to start from works in its frame, and a change to it shows without a reload', async ({ page, request, session }) => {
  const headers = await adminAuth(request)
  const send = async (method: 'post' | 'patch', path: string, data: unknown) => {
    const answer = await request[method](path, { headers, data })
    expect(answer.ok(), await answer.text()).toBe(true)
    return answer.json()
  }
  await send('post', '/api/table_def', {
    name: 'Task', module: 'To Do', title_column: 'title',
    columns: [
      { column_name: 'title', label: 'Title', column_type: 'Data', reqd: true },
      { column_name: 'status', label: 'Status', column_type: 'Choice', choices: 'Open\nDone' },
      { column_name: 'assigned_to', label: 'Assigned To', column_type: 'Reference', reference_table: 'Person' },
      { column_name: 'due_on', label: 'Due On', column_type: 'Date' },
    ],
  })
  for (const title of ['Order new price tags', 'Call the electrician']) await send('post', '/api/table/Task', { title, status: 'Open', due_on: new Date().toISOString().slice(0, 10) })
  const saved = await send('post', '/api/table/Page', { row_id: 'to-do', title: 'To Do', module: 'To Do', draft_html: PAGE_STARTER })

  await session.visit('/featherbase/admin/page/to-do')
  const drawn = page.frameLocator('[data-testid="page-frame"]')
  await expect(drawn.locator('#week')).toHaveText('2')

  await drawn.getByRole('row', { name: /Call the electrician/ }).getByRole('button', { name: 'Mark Done' }).click()
  await expect(drawn.getByRole('row', { name: /Call the electrician/ })).toHaveCount(0)
  await expect(drawn.locator('#week')).toHaveText('1')

  // A button the page wrote, drawn by the shell; what it chose is in the shell's address.
  await page.getByRole('button', { name: 'Only Mine' }).click()
  await expect(drawn.getByRole('row', { name: /Order new price tags/ })).toHaveCount(0)
  expect(new URL(page.url()).searchParams.get('mine')).toBe('yes')

  await send('patch', '/api/table/Page/to-do', { draft_html: PAGE_STARTER.replace('Due This Week', 'Due In Seven Days'), updated_at: saved.updated_at })
  await expect(drawn.getByText('Due In Seven Days')).toBeVisible()
})

// #1933: the frame is a document of its own, so only a browser shows where its links really lead.
test('a record link on a page opens the record, by a click and in a new tab', async ({ page, context, request, session }) => {
  const headers = await adminAuth(request)
  const send = async (path: string, data: unknown) => {
    const answer = await request.post(path, { headers, data })
    expect(answer.ok(), await answer.text()).toBe(true)
    return answer.json()
  }
  await send('/api/table_def', { name: 'Shop Holiday', module: 'To Do', title_column: 'title', columns: [{ column_name: 'title', label: 'Title', column_type: 'Data', reqd: true }] })
  const { row_id } = await send('/api/table/Shop Holiday', { title: 'Stock Day' })
  await send('/api/table/Page', { row_id: 'shop-holidays', title: 'Shop Holidays', module: 'To Do',
    html: `<fb-list table="Shop Holiday"></fb-list><p>Next: <fb-record table="Shop Holiday" row="${row_id}">the stock day</fb-record></p>` })
  const record = rowHref('Shop Holiday', row_id)
  const drawn = page.frameLocator('[data-testid="page-frame"]')

  for (const name of ['Stock Day', 'the stock day']) {
    await session.visit('/featherbase/admin/page/shop-holidays')
    const link = drawn.getByRole('link', { name, exact: true })
    await expect(link).toHaveAttribute('href', record)
    const [tab] = await Promise.all([context.waitForEvent('page'), link.click({ modifiers: ['ControlOrMeta'] })])
    await expect(tab.getByRole('heading', { name: 'Stock Day' })).toBeVisible()
    expect(new URL(tab.url()).pathname).toBe(record)
    await tab.close()
    await link.click()
    await expect(page.getByRole('heading', { name: 'Stock Day' })).toBeVisible()
    expect(new URL(page.url()).pathname).toBe(record)
  }
})

// A page made while trying an attendance screen: some browsers never say that a script written in the page has run.
test("a page's scripts run in order in a browser that does not say when each has run, and a wrong one is reported", async ({ page, request, session }) => {
  const headers = await adminAuth(request)
  await page.addInitScript(() => document.addEventListener('load', (event) => {
    if (event.target instanceof HTMLScriptElement && !event.target.src) event.stopImmediatePropagation()
  }, true))
  const html = `<p id="said">Nothing yet</p>
<script type="module">await new Promise((go) => setTimeout(go, 50)); window.first = 'First'</script>
<script type="module">throw new Error('The second is wrong')</script>
<script type="module">document.getElementById('said').textContent = window.first + ', then third' // the last line is a comment</script>`
  const saved = await request.post('/api/table/Page', { headers, data: { row_id: 'in-order', title: 'In Order', module: 'To Do', draft_html: html } })
  expect(saved.ok(), await saved.text()).toBe(true)

  await session.visit('/featherbase/admin/page/in-order')
  await expect(page.frameLocator('[data-testid="page-frame"]').locator('#said')).toHaveText('First, then third')
  await expect.poll(async () => (await (await request.get('/api/table/Page/in-order', { headers })).json()).problem).toContain('The second is wrong')
})

// #1785: the page guide's fb.read and fb.run, by a page saved in Featherbase, over a real installed app.
test("a page shows what an app's read answered, and its button runs one of the app's actions", async ({ page, request, session }) => {
  const headers = await adminAuth(request)
  const installed = await request.post('/api/install_app', { headers, data: { name: 'grantproof' } })
  expect([201, 409]).toContain(installed.status())
  const html = `<ul id="gifts"></ul><button id="give">Give Books</button><p id="said"></p>
<script type="module">
  const said = document.getElementById('said')
  async function draw() {
    const { choices } = await fb.read('grantproof/gift_options', { person: 'Asha' })
    document.getElementById('gifts').replaceChildren(...choices.map(({ label, given }) => {
      const gift = document.createElement('li')
      gift.textContent = given ? label + ', given' : label
      return gift
    }))
  }
  document.getElementById('give').onclick = async () => {
    const { given } = await fb.run('grantproof/give_gift', { person: 'Asha', gift: 'b' })
    said.textContent = 'The app gave ' + given
    await draw()
  }
  await draw()
</script>`
  const saved = await request.post('/api/table/Page', { headers, data: { row_id: 'gifts', title: 'Gifts', module: 'To Do', html } })
  expect(saved.ok(), await saved.text()).toBe(true)

  await session.visit('/featherbase/admin/page/gifts')
  const drawn = page.frameLocator('[data-testid="page-frame"]')
  await expect(drawn.locator('#gifts li')).toHaveText(['Apples', 'Books', 'Refused one'])
  await drawn.getByRole('button', { name: 'Give Books' }).click()
  await expect(drawn.locator('#said')).toHaveText('The app gave b')
  await expect(drawn.locator('#gifts li')).toHaveText(['Apples', 'Books, given', 'Refused one'])
  const kept = await (await request.get('/api/table/grantproof.gift?fields=["person","gift"]', { headers })).json()
  expect(kept.data).toMatchObject([{ person: 'Asha', gift: 'b' }])
})
