// The app, used as a person would, in a real browser, on a local Featherbase with made-up data (scripts/seed-made-up.mts).
//   SITE=http://localhost:5371/tickets/ npm run test:browser
//   PART=2/4        only the second quarter of the tests, so that four can run side by side
//   SIGNED_IN=…     a file that keeps the sign-ins, so that tests run side by side do not all sign in
//   PLAYWRIGHT=…    where Playwright is, when it is not installed here
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { after, before, test } from 'node:test'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright')
const SITE = process.env.SITE ?? 'http://localhost:5173/tickets/'
assert(['localhost', '127.0.0.1'].includes(new URL(SITE).hostname), 'These tests write: a local site only')
const { version } = JSON.parse(readFileSync(new URL('../../featherbase.json', import.meta.url), 'utf8'))
const [PART, PARTS] = (process.env.PART ?? '1/1').split('/').map(Number)
const PASSWORD = 'made-up-people-only-1', run = Date.now().toString(36) + process.pid
let browser, nth = 0, n = 0
let people = {}
before(async () => {
  browser = await chromium.launch()
  const kept = process.env.SIGNED_IN
  if (kept && existsSync(kept)) { people = JSON.parse(readFileSync(kept, 'utf8')); return }
  for (const who of ['admin', 'arjun', 'kavya', 'rohan', 'meera']) {
    const context = await browser.newContext(), usr = who === 'admin' ? 'Administrator' : `${who}@tickets.example.test`
    assert.equal((await context.request.post(new URL('/api/login', SITE).href, { data: { usr, pwd: who === 'admin' ? 'admin' : PASSWORD } })).status(), 200, `${who} signs in`)
    const { row_id, full_name } = await (await context.request.get(new URL('/api/whoami', SITE).href)).json()
    people[who] = { row_id, full_name, cookies: await context.cookies() }
    await context.close()
  }
  if (kept) writeFileSync(kept, JSON.stringify(people))
})
after(() => browser.close())

const ask = async (page, path, body) => page.evaluate(async ([path, body, version]) => {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': `tickets@${version}` }, ...(body ? { body: JSON.stringify(body) } : {}) })
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
  return r.json()
}, [path, body, version])
const act = async (page, name, payload) => (await ask(page, `/api/app_actions/tickets/${name}`, { idempotencyKey: crypto.randomUUID(), payload })).result.ticket
const read = async (page, name, payload) => { const r = (await ask(page, `/api/app_reads/tickets/${name}`, { payload })).result; return r.answer ?? r }
const make = (page, values = {}) => act(page, 'create', { title: name(), kind: 'generic', original: 'Please look at this', details: {}, ...values })
const now = async (page, id) => (await read(page, 'detail', { row_id: id })).ticket
const change = async (page, id, name, values = {}) => act(page, name, { row_id: id, updated_at: (await now(page, id)).updated_at, ...values })
const chosen = async (page) => (await ask(page, '/api/app_choices/tickets')).choices
/** The person has chosen nothing, as this browser knows it too. Says whether there was anything to forget. */
async function forget(page) {
  const names = Object.keys(await chosen(page))
  for (const name of names) await page.evaluate(([path, version]) => fetch(path, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': version }, body: '{"value":null}' }), [`/api/app_choices/tickets/${name}`, `tickets@${version}`])
  if (names.length) await page.evaluate(() => { for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (/^featherbase:seen:.*:(choices|unsaved):/.test(key)) store.removeItem(key) })
  return names.length > 0
}
const save = async (page, table, row) => { const r = await ask(page, '/api/save_row', { table, row }); return r.data ?? r }
const name = () => `Test ${run}-${++n}.`
async function until(check, what) {
  let last
  for (let i = 0; i < 60; i++) { try { return await check() } catch (e) { last = e } await new Promise((r) => setTimeout(r, 80)) }
  throw new Error(`${what}: ${last?.message}`)
}
const state = (page, id, want) => until(async () => assert.equal((await now(page, id)).ticket_state, want), `${id} is ${want}`)

const by = (page, id) => page.getByTestId(id)
const row = (page, title) => by(page, 'row').filter({ has: page.getByRole('link', { name: title, exact: true }) })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const choose = (page, what) => page.getByRole('menuitem', { name: what, exact: true }).click()
/** What can be done with the picked: its button, or its line in More where the button does not fit. */
const press = async (page, id, words) => { const one = by(page, 'selection-bar').getByTestId(id); await one.waitFor({ state: 'attached' }); if (await one.isVisible()) return one.click(); await by(page, 'more-actions').click(); await choose(page, words) }
const more = async (page, what) => { await by(page, 'actions').getByTestId('more').click(); await choose(page, what) }
const visit = async (page, to) => { await page.goto(`${SITE}${to}`); await by(page, 'tickets-page').or(by(page, 'title')).or(page.getByText('This ticket is not here')).first().waitFor() }
const fill = async (page, values) => { for (const [k, v] of Object.entries(values)) await by(page, `field-${k}`).fill(v); await by(page, 'asks-done').click() }
/** Yes to the question that is asked before a ticket is given to somebody, which says `asks`. */
const yes = async (page, asks) => { const box = by(page, 'asks'); await box.getByText(asks).waitFor(); await by(box, 'asks-done').click() }
/** The comment box is one line until it is pressed. */
const writeComment = async (page, words) => { await button(page, 'Write a comment').click(); await page.getByPlaceholder(/Write a comment/).fill(words) }
const opened = (page, title) => until(async () => { const t = by(page, 'title'); assert.equal(await t.evaluate((e) => e.value ?? e.textContent), title) }, `${title} is open`)

async function as(who, size = { width: 1440, height: 860 }) {
  const context = await browser.newContext({ viewport: size }), { cookies, ...user } = people[who]
  await context.addInitScript((user) => localStorage.setItem('fc_user', user), JSON.stringify({ ...user, email: null }))
  await context.addCookies(cookies)
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(String(e)))
  return page
}
/** One test: its own page, as support unless said, and no error on the page at the end. */
const it = (words, body, { who = 'admin', size } = {}) => nth++ % PARTS === PART - 1 && test(words, async () => {
  const page = await as(who, size), others = [], other = async (name) => { const p = await as(name); await visit(p, '?all'); others.push(p); return p }
  try {
    await visit(page, '?all')
    // What the test before chose is the same person's here too.
    if (await forget(page)) await visit(page, '?all')
    await body(page, other)
    assert.deepEqual(page.errors, [], 'errors on the page')
  } catch (e) { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${words.replace(/\W+/g, '-').slice(0, 60)}.png` }); throw e } finally { for (const p of [page, ...others]) await p.context().close() }
})

it('raise a ticket: its first words above the list, the rest beside it', async (page) => {
  const title = name()
  await page.keyboard.press('n')
  await by(page, 'raise-box').fill(title)
  await page.keyboard.press('Enter')
  assert.equal(await by(page, 'new-title').inputValue(), title)
  await by(page, 'type-select').selectOption('quality')
  await by(page, 'new-message').fill('The total is wrong')
  await by(page, 'field-source').fill('Orders')
  await by(page, 'new-urgent').check()
  await by(page, 'raise').click()
  await opened(page, title)
  await row(page, title).getByText('Urgent').waitFor()
  const id = await row(page, title).getAttribute('data-row'), d = await read(page, 'detail', { row_id: id })
  assert.deepEqual([d.ticket.kind, d.ticket.urgent, d.details.original, d.details.source], ['quality', true, 'The total is wrong', 'Orders'])
})
it('start, put on hold, resume, resolve and reopen, each from the ticket', async (page) => {
  const t = await make(page)
  await visit(page, `?all&ticket=${t.row_id}`)
  await by(page, 'next').click(); await state(page, t.row_id, 'In progress')
  await until(async () => assert.equal(await by(page, 'next').textContent(), 'Resolve'), 'Resolve is next')
  await by(page, 'facts').getByTestId('status').click(); await choose(page, 'Put On Hold')
  await fill(page, { reason: 'Waiting for the supplier' }); await state(page, t.row_id, 'On hold')
  await until(async () => assert.equal(await by(page, 'next').textContent(), 'Resume'), 'Resume is next')
  await by(page, 'next').click(); await state(page, t.row_id, 'In progress')
  await until(async () => assert.equal(await by(page, 'next').textContent(), 'Resolve'), 'Resolve is next again')
  await by(page, 'next').click(); await fill(page, { reason: 'Fixed', reference: 'The report' }); await state(page, t.row_id, 'Resolved')
  await until(async () => assert.equal(await by(page, 'next').textContent(), 'Reopen'), 'Reopen is next')
  await by(page, 'next').click(); await fill(page, { reason: 'It is back' }); await state(page, t.row_id, 'In progress')
  await by(page, 'support-only').locator('summary').click()
  await by(page, 'timeline').getByText('Waiting for the supplier').waitFor()
})
it('a reason half written is not lost by a press elsewhere', async (page) => {
  const t = await make(page)
  await visit(page, `?all&ticket=${t.row_id}`)
  await by(page, 'cancel').click()
  await by(page, 'field-reason').fill('Raised by')
  await by(page, 'head').locator('h1').click()
  assert.equal(await by(page, 'field-reason').inputValue(), 'Raised by')
  // Another ticket: the box closes, so that it can never cancel the one that is not on the page, and its words wait for the first.
  const b = await make(page); await visit(page, `?all&ticket=${t.row_id}`); await opened(page, t.title)
  await by(page, 'cancel').click(); await until(async () => assert.equal(await by(page, 'field-reason').inputValue(), 'Raised by'), 'kept after a reload')
  for (const go of [() => row(page, b.title).getByRole('link').click(), () => page.locator('featherbase-sidebar [data-sidebar-item=mine]').click()]) {
    await go(); await by(page, 'asks').waitFor({ state: 'detached' })
    await visit(page, `?all&ticket=${b.row_id}`); await opened(page, b.title); await by(page, 'cancel').click(); assert.equal(await by(page, 'field-reason').inputValue(), ''); await button(by(page, 'asks'), 'Close').click()
    await row(page, t.title).getByRole('link').click(); await opened(page, t.title); await by(page, 'cancel').click(); assert.equal(await by(page, 'field-reason').inputValue(), 'Raised by')
  }
  await fill(page, { reason: 'Raised by accident' }); await state(page, t.row_id, 'Cancelled'); assert.equal((await now(page, b.row_id)).ticket_state, 'New')
})
it('a box opened for picked tickets closes when the pick changes, and never does anything to one let go', async (page) => {
  const [a, b, c] = [await make(page), await make(page), await make(page)], pick = (t) => row(page, t.title).getByTestId('pick').click()
  await visit(page, '?all'); await pick(a); await pick(b)
  await press(page, 'cancel', 'Cancel'); await by(page, 'field-reason').fill('Raised twice')
  await pick(b); await by(page, 'asks').waitFor({ state: 'detached' }); await pick(c)
  await press(page, 'cancel', 'Cancel'); assert.equal(await by(page, 'field-reason').inputValue(), '')
  await fill(page, { reason: 'Not needed' }); await state(page, a.row_id, 'Cancelled'); await state(page, c.row_id, 'Cancelled'); assert.equal((await now(page, b.row_id)).ticket_state, 'New')
  await pick(b); await press(page, 'assign', 'Assign To'); await by(page, 'pick-person').waitFor(); await pick(b); await by(page, 'pick-person').waitFor({ state: 'detached' })
})
it('assign from the row, take it back, and mark urgent and undo', async (page) => {
  const t = await make(page)
  await visit(page, '?all')
  await row(page, t.title).getByTestId('cell-person').click()
  await by(page, 'pick-person').fill('arj'); await page.keyboard.press('Enter'); await yes(page, 'Assign to Arjun Rao and email them?')
  await until(async () => assert.equal((await now(page, t.row_id)).assigned_to, people.arjun.row_id), 'Arjun has it')
  await button(page, 'Undo').click()
  await until(async () => assert.equal((await now(page, t.row_id)).assigned_to ?? null, null), 'nobody has it')
  await row(page, t.title).getByRole('link').click()
  await opened(page, t.title)
  await more(page, 'Mark Urgent')
  await until(async () => assert.equal((await now(page, t.row_id)).urgent, true), 'urgent')
  await button(page, 'Undo').click()
  await until(async () => assert.equal(Boolean((await now(page, t.row_id)).urgent), false), 'not urgent')
})
it('asks before a ticket is given away or taken from somebody, and not before one nobody has is taken', async (page, other) => {
  const t = await make(page), has = (who, what) => until(async () => assert.equal((await now(page, t.row_id)).assigned_to ?? null, who), what)
  const person = async (words) => { await by(page, 'facts').getByTestId('assign').click(); await by(page, 'pick-person').fill(words); await page.keyboard.press('Enter') }
  await visit(page, `?all&ticket=${t.row_id}`); await opened(page, t.title)
  await person('arj'); await by(page, 'asks').getByText('Assign to Arjun Rao and email them?').waitFor()
  await button(by(page, 'asks'), 'Close').click(); await by(page, 'asks').waitFor({ state: 'detached' }); await has(null, 'still nobody')
  await more(page, 'Take It'); await has(people.admin.row_id, 'taken at once'); assert.equal(await by(page, 'asks').count(), 0)
  await person('arj'); await yes(page, 'Assign to Arjun Rao and email them?'); await has(people.arjun.row_id, 'Arjun has it')
  await visit(page, `?all&ticket=${t.row_id}`); await opened(page, t.title)
  await more(page, 'Take It'); await yes(page, 'Take it from Arjun Rao?'); await has(people.admin.row_id, 'taken from Arjun')
  await change(page, t.row_id, 'edit', { assigned_to: people.arjun.row_id }); await visit(page, `?all&ticket=${t.row_id}`); await opened(page, t.title)
  await by(page, 'facts').getByTestId('assign').click(); await by(page, 'person-option').filter({ hasText: 'Nobody' }).click()
  await yes(page, 'Remove the assignee?'); await has(null, 'nobody has it')
  const his = await make(page), meera = await other('meera'); await change(page, his.row_id, 'edit', { assigned_to: people.arjun.row_id }); await visit(meera, '?all')
  for (const one of [t, his]) await row(meera, one.title).getByTestId('pick').click()
  await press(meera, 'assign', 'Assign To'); await by(meera, 'pick-person').fill('meera'); await meera.keyboard.press('Enter')
  await yes(meera, 'Take 2 tickets, 1 of them from Arjun Rao?'); await has(people.meera.row_id, 'both are taken')
})
it('a list shows only one status, also the finished ones, until the filter is taken away', async (page) => {
  const fresh = await make(page), done = await make(page); await change(page, done.row_id, 'cancel', { reason: 'Not needed' })
  const only = async (by_, value) => { await by(page, 'filter-by').click(); await choose(page, by_); await page.getByRole('menuitem', { name: new RegExp(`^${value}\\s*\\d+$`) }).click() }
  await visit(page, '?all'); await row(page, fresh.title).waitFor()
  await only('Status', 'New'); await by(page, 'filters').getByText('Status: New').waitFor()
  await row(page, fresh.title).waitFor(); assert.equal(await row(page, done.title).count(), 0)
  await only('Status', 'Cancelled'); await row(page, done.title).waitFor(); assert.equal(await row(page, fresh.title).count(), 0)
  assert.equal(await by(page, 'filter-chip').count(), 1, 'one status at a time')
  await by(page, 'layout-board').click(); await by(page, 'tile').filter({ hasText: done.title }).waitFor(); assert.equal(await by(page, 'tile').filter({ hasText: fresh.title }).count(), 0)
  await page.getByRole('button', { name: 'Remove Status filter' }).click(); await by(page, 'tile').filter({ hasText: fresh.title }).waitFor()
})
it('many at once: pick, mark urgent, assign, resolve; one changed meanwhile is said', async (page) => {
  const all = [await make(page), await make(page), await make(page)]
  await visit(page, '?all')
  // A change that went through lets go of what was picked.
  const pick = async () => { for (const t of all) await row(page, t.title).getByTestId('pick').click() }
  await pick()
  await press(page, 'urgency', 'Urgency'); await choose(page, 'Urgent')
  await until(async () => { for (const t of all) assert.equal((await now(page, t.row_id)).urgent, true) }, 'all urgent')
  await by(page, 'said').getByText('3 tickets marked urgent').waitFor()
  await pick()
  await press(page, 'assign', 'Assign To')
  await by(page, 'pick-person').fill('rohan'); await page.keyboard.press('Enter'); await yes(page, /^Assign 3 tickets to Rohan .* and email them\?$/)
  await until(async () => { for (const t of all) assert.equal((await now(page, t.row_id)).assigned_to, people.rohan.row_id) }, 'all given')
  await by(page, 'said').getByText('3 tickets assigned').waitFor()
  await pick()
  await change(page, all[1].row_id, 'start')
  await by(page, 'resolve').click()
  await fill(page, { reason: 'Done together', reference: 'The report' })
  await by(page, 'said').getByText(/2 tickets resolved. 1 not: changed meanwhile/).waitFor()
  assert.deepEqual([(await now(page, all[0].row_id)).ticket_state, (await now(page, all[1].row_id)).ticket_state], ['Resolved', 'In progress'])
})
it('search finds by words, number and person, in finished ones too, and Escape ends it', async (page) => {
  const a = await make(page), b = await make(page)
  await change(page, b.row_id, 'cancel', { reason: 'Not needed' })
  await visit(page, '?all')
  await page.keyboard.press('/')
  await page.keyboard.type(a.title)
  await until(async () => assert.equal(await by(page, 'row').count(), 1), 'one row')
  await by(page, 'search-box').fill(b.row_id)
  await row(page, b.title).waitFor()
  await by(page, 'search-box').fill('zzz nothing')
  await page.getByText('Nothing matches').waitFor()
  await page.keyboard.press('Escape')
  await row(page, a.title).waitFor()
  assert.equal(await by(page, 'search-box').count(), 0)
})
it('raising a ticket ends the search, and a search keeps the open ticket open', async (page) => {
  const a = await make(page), b = await make(page)
  await visit(page, `?all&ticket=${a.row_id}`)
  await opened(page, a.title)
  await page.keyboard.press('/'); await page.keyboard.type(b.title)
  await until(async () => assert.equal(await by(page, 'row').count(), 1), 'one row')
  await opened(page, a.title)
  const title = name()
  await by(page, 'raise-box').fill(title); await page.keyboard.press('Enter')
  await by(page, 'new-message').fill('More'); await by(page, 'raise').click()
  await row(page, title).waitFor(); await row(page, a.title).waitFor()
})
it('Assigned To describes people as everywhere, finds them by what it says, and offers nobody who left; the same for many at once', async (page) => {
  const code = `Nila${Date.now().toString(36)}`
  const add = (known, more = {}) => save(page, 'Person', { full_name: `${known} Menon`, display_name: known, email: `${known.toLowerCase()}@tickets.example.test`, external_label: 'Consultant', external_position: 'Stock Controller', external_company: 'Lakeside Fashions', ...more })
  const here = await add(code), left = await add(`${code}left`, { enabled: false })
  const setting = async () => { const r = await ask(page, '/api/table/App%20Setting/tickets.assignees'); return r.data ?? r }
  const was = await setting(), list = typeof was.value === 'string' ? JSON.parse(was.value) : was.value
  await save(page, 'App Setting', { row_id: was.row_id, updated_at: was.updated_at, value: JSON.stringify([...list, here.row_id, left.row_id]) })
  try {
    const all = [await make(page), await make(page)], option = by(page, 'person-option').filter({ hasText: code })
    const line = async () => { await option.first().waitFor(); assert.equal(await option.count(), 1, 'nobody who left'); await until(async () => assert.match((await option.innerText()).replace(/\s+/g, ' '), new RegExp(`^${code} \\(${code} Menon\\) ·? ?Stock Controller at Lakeside Fashions · Consultant$`)), 'their line') }
    await visit(page, '?all')
    await row(page, all[0].title).getByTestId('cell-person').click(); await line()
    await by(page, 'pick-person').fill('stock contr'); await line()
    await page.keyboard.press('Enter'); await yes(page, new RegExp(`^Assign to .*${code}`))
    await until(async () => assert.equal((await now(page, all[0].row_id)).assigned_to, here.row_id), 'they have it')
    for (const t of all) await row(page, t.title).getByTestId('pick').click()
    await press(page, 'assign', 'Assign To'); await line()
    await by(page, 'person-option').filter({ hasText: 'Nobody' }).waitFor()
    await by(page, 'pick-person').fill(`${code} menon`); await line(); await option.click(); await yes(page, /^Assign 2 tickets to/)
    await until(async () => assert.equal((await now(page, all[1].row_id)).assigned_to, here.row_id), 'both')
  } finally { const now = await setting(); await save(page, 'App Setting', { row_id: now.row_id, updated_at: now.updated_at, value: JSON.stringify(list) }) }
})
/** Whether any words or signs in it are drawn over others, or squeezed to a letter a line. */
const crowded = (locator) => locator.evaluate((e) => {
  const words = [], walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) if (walk.currentNode.textContent.trim()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); if (r.getBoundingClientRect().width < 4) return true; words.push(...r.getClientRects()) }
  words.push(...[...e.querySelectorAll('svg')].map((x) => x.getBoundingClientRect()))
  return e.getBoundingClientRect().height > 90 || words.some((a, i) => words.slice(i + 1).some((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 2 && b.top < a.bottom - 2))
})
it('Assigned To has the person themselves first, marked (me), and no words are drawn over others', async (page) => {
  const t = await make(page); await visit(page, '?all'); await row(page, t.title).getByTestId('cell-person').click()
  const first = by(page, 'person-option').first()
  await until(async () => assert.match((await first.innerText()).replace(/\s+/g, ' '), /^Meera Nair \(me\)/), 'her own line')
  for (const option of await by(page, 'person-option').all()) assert.equal(await crowded(option), false, await option.innerText())
  await page.keyboard.press('Enter'); await until(async () => assert.equal((await now(page, t.row_id)).assigned_to, people.meera.row_id), 'she has it')
}, { who: 'meera' })
it('the Board: a drop makes the move that leads there, asks what it needs, or says why not', async (page) => {
  const t = await make(page)
  await visit(page, '?all&view=board')
  const lane = (title) => page.locator(`[data-testid=lane][aria-label="${title}"]`), tile = by(page, 'tile').filter({ hasText: t.title })
  await tile.dragTo(lane('In Progress')); await state(page, t.row_id, 'In progress')
  await lane('In Progress').getByText(t.title).waitFor()
  await tile.dragTo(lane('New')); await page.getByText(/can go to .*, not to New/).first().waitFor()
  await tile.dragTo(lane('On Hold')); await fill(page, { reason: 'Waiting' }); await state(page, t.row_id, 'On hold')
  await by(page, 'group-by').click(); await choose(page, 'Assigned To')
  await tile.dragTo(lane('Arjun Rao')); await yes(page, /^Assign to Arjun Rao/); await until(async () => assert.equal((await now(page, t.row_id)).assigned_to, people.arjun.row_id), 'Arjun has it')
})
it('the sidebar: its rows change the list without loading the page again, and Back goes back', async (page) => {
  await page.evaluate(() => { window.same = true })
  const side = page.locator('featherbase-sidebar')
  await side.locator('[data-sidebar-item=mine]').click()
  await page.getByRole('heading', { level: 1, name: 'My Tickets' }).waitFor()
  await side.locator('[data-sidebar-item=type-generic]').click()
  await page.getByRole('heading', { level: 1, name: 'General Request' }).waitFor()
  await page.goBack(); await page.getByRole('heading', { level: 1, name: 'My Tickets' }).waitFor()
  assert.equal(await page.evaluate(() => window.same), true)
})
it('what the platform keeps in the address stays while a ticket is opened, and goes with a new list', async (page) => {
  const a = await make(page), search = () => page.evaluate(() => location.search)
  await visit(page, `?type=generic&group=none&ticket=${a.row_id}&other=a%20b`); await opened(page, a.title)
  await page.evaluate(() => history.replaceState({ theirs: 1 }, '', location.href))
  await by(page, 'group-by').click(); await choose(page, 'Status')
  await until(async () => assert.match(await search(), /^\?type=generic&ticket=.*&other=a%20b$/), 'grouped anew')
  assert.deepEqual(await page.evaluate(() => history.state), { theirs: 1 })
  await page.locator('featherbase-sidebar [data-sidebar-item=mine]').click()
  await page.getByRole('heading', { level: 1, name: 'My Tickets' }).waitFor()
  assert.doesNotMatch(await search(), /other=/)
  // A ticket alone in a link: the address is filled in, and the rest kept.
  await visit(page, `?ticket=${a.row_id}&other=1`); await opened(page, a.title)
  await until(async () => assert.match(await search(), /^\?all&.*&other=1$/), 'filled in')
})
it('a list with little room keeps its titles', async (page) => {
  const a = await make(page)
  await page.setViewportSize({ width: 960, height: 860 })
  await visit(page, `?all&ticket=${a.row_id}`); await opened(page, a.title)
  const link = row(page, a.title).getByRole('link')
  assert.ok(await link.evaluate((e) => e.parentElement.clientWidth) > 60, 'the title is there to read')
  assert.equal(await by(page, 'head').evaluate((e) => e.scrollWidth > e.clientWidth), false)
  await row(page, a.title).getByRole('button', { name: 'Status: New', exact: true }).waitFor()
})
it('click, arrows, Enter, Escape: beside, the next one, the whole page, and back', async (page) => {
  const a = await make(page), b = await make(page)
  await visit(page, '?type=generic&group=none')
  await row(page, b.title).getByRole('link').click(); await opened(page, b.title)
  // Other tests raise tickets too: down to wherever the older one is.
  for (let i = 0; i < 8 && await by(page, 'title').evaluate((e) => e.value ?? e.textContent) !== a.title; i++) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(80) }
  await opened(page, a.title)
  await page.evaluate(() => document.activeElement?.blur())
  await page.keyboard.press('Enter'); await by(page, 'full-page').waitFor()
  await page.keyboard.press('Escape'); await by(page, 'beside').waitFor()
  await page.keyboard.press('Escape'); await until(async () => assert.equal(await by(page, 'beside').count(), 0), 'closed')
  await row(page, a.title).getByTestId('number').dblclick(); await by(page, 'full-page').waitFor()
})
it('the title and the wording are changed in place, and the earlier wording is kept', async (page) => {
  const t = await make(page), title = name()
  await visit(page, `?all&ticket=${t.row_id}`)
  await opened(page, t.title)
  await until(async () => assert.equal(await by(page, 'title').evaluate((e) => e.tagName), 'TEXTAREA'), 'the title can be typed in')
  await by(page, 'title').fill(title); await page.keyboard.press('Enter')
  await until(async () => assert.equal((await now(page, t.row_id)).title, title), 'renamed')
  await more(page, 'Correct The Wording')
  assert.equal(await by(page, 'wording').evaluate((e) => getComputedStyle(e).borderTopWidth), '1px', 'its box is a field')
  await by(page, 'wording').fill('What I meant'); await by(page, 'wording').blur()
  await until(async () => assert.equal((await read(page, 'detail', { row_id: t.row_id })).details.original, 'What I meant'), 'reworded')
  await by(page, 'earlier').waitFor()
})
it('a title somebody else changed meanwhile is not written over', async (page) => {
  const t = await make(page)
  await visit(page, `?all&ticket=${t.row_id}`)
  await until(async () => assert.equal(await by(page, 'title').evaluate((e) => e.tagName), 'TEXTAREA'), 'the title can be typed in')
  await by(page, 'title').fill('Mine'); await change(page, t.row_id, 'edit', { title: 'Theirs' })
  await page.keyboard.press('Enter')
  await page.getByText('Theirs').first().waitFor()
  assert.equal((await now(page, t.row_id)).title, 'Theirs')
})
it('support: a note of its own, evidence, and a changed request; what everyone reads is said in Comments', async (page, other) => {
  const kavya = await other('kavya'), t = await make(kavya)
  await visit(page, `?all&ticket=${t.row_id}`)
  await by(page, 'actions').getByTestId('more').click(); await page.getByRole('menuitem').first().waitFor()
  const offered = await page.getByRole('menuitem').allTextContents(); await page.keyboard.press('Escape')
  assert.deepEqual(['Publish An Update', 'Add A Note', 'Add A Support Note'].filter((x) => offered.includes(x)), ['Add A Support Note'])
  // An update published before still shows.
  await change(page, t.row_id, 'edit', { public_update: 'We found the cause' }); await visit(page, `?all&ticket=${t.row_id}`)
  await by(page, 'public-update').getByText('We found the cause').waitFor()
  await more(page, 'Add A Support Note'); await fill(page, { text: 'Secret thought' })
  await by(page, 'support-only').getByText('only support reads it').waitFor(); await by(page, 'support-only').locator('summary').click(); await by(page, 'timeline').getByText('Secret thought').waitFor()
  await more(page, 'Record Evidence'); await fill(page, { expected: '10', observed: '12', reference: 'The report', observed_at: '2026-12-22T10:00' })
  await by(page, 'timeline').getByText('recorded evidence').waitFor()
  await more(page, 'Edit Request')
  await by(page, 'edit-request').getByTestId('type-select').selectOption('quality')
  await by(page, 'field-source').fill('Orders'); await by(page, 'save-request').click()
  await by(page, 'details').getByText('Orders').waitFor()
  // Whoever raised it sees the update, and not the note.
  await visit(kavya, `?all&ticket=${t.row_id}`)
  await by(kavya, 'public-update').getByText('We found the cause').waitFor()
  assert.equal(await kavya.getByText('Secret thought').count(), 0)
  assert.equal(JSON.stringify(await read(kavya, 'detail', { row_id: t.row_id })).includes('Secret thought'), false)
})
it('whoever raised a ticket may start, hold, resolve, reopen and cancel it, but not assign it', async (page) => {
  const t = await make(page)
  await visit(page, `?raised&ticket=${t.row_id}`)
  await by(page, 'message').getByText('Please look at this').waitFor()
  await by(page, 'facts').getByTestId('status').click()
  await page.getByRole('menuitem').first().waitFor()
  assert.deepEqual(await page.getByRole('menuitem').allTextContents(), ['Start', 'Put On Hold', 'Resolve', 'Cancel Ticket'])
  await choose(page, 'Resolve'); await fill(page, { reason: 'Sorted it out' }); await state(page, t.row_id, 'Resolved')
  assert.equal(await by(page, 'facts').getByTestId('assign').evaluate((e) => e.tagName), 'SPAN')
  await by(page, 'what-was-done').locator('summary').click(); await by(page, 'timeline').getByText('Sorted it out').waitFor()
}, { who: 'kavya' })
it('whoever has a ticket hands it over, and reads its details', async (page, other) => {
  const kavya = await other('kavya'), admin = await other('admin'), t = await make(kavya)
  await change(admin, t.row_id, 'edit', { assigned_to: people.arjun.row_id })
  await visit(page, `?mine&ticket=${t.row_id}`)
  await by(page, 'message').getByText('Please look at this').waitFor()
  await by(page, 'facts').getByTestId('assign').click()
  await by(page, 'pick-person').fill('rohan'); await page.keyboard.press('Enter'); await yes(page, /^Hand it over to Rohan/)
  await until(async () => assert.equal((await now(admin, t.row_id)).assigned_to, people.rohan.row_id), 'Rohan has it')
}, { who: 'arjun' })
it('somebody else sees that a ticket is there, and nothing that is private, and can change nothing', async (page, other) => {
  const kavya = await other('kavya'), t = await make(kavya, { original: 'Between us' })
  await visit(page, `?all&ticket=${t.row_id}`)
  await by(page, 'private').waitFor()
  assert.equal(await page.getByText('Between us').count(), 0)
  assert.equal(await by(page, 'next').count() + await by(page, 'cancel').count(), 0)
  await by(page, 'facts').getByTestId('status').click()
  await page.getByText(/Only the person who raised it/).first().waitFor()
  for (const [action, values] of [['set_urgent', { urgent: true }], ['hold', { reason: 'x' }], ['start', {}], ['cancel', { reason: 'x' }], ['edit', { title: 'x' }]])
    await assert.rejects(change(page, t.row_id, action, values), /40[03]|417/, `${action} is refused`)
}, { who: 'rohan' })
it('sharing, from "…": that person then reads it', async (page, other) => {
  const rohan = await other('rohan'), t = await make(page)
  await visit(page, `?raised&ticket=${t.row_id}`)
  await by(page, 'message').waitFor(); await by(page, 'share-button').waitFor({ state: 'attached' })
  await more(page, 'Share')
  const panel = by(page, 'share-panel'); await panel.waitFor()
  const box = await panel.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 1440 && box.y >= 0, 'the panel is on the screen')
  await panel.getByRole('combobox').or(panel.getByRole('textbox')).first().fill('Rohan')
  await panel.getByText(/^Rohan Das/).last().click()
  await by(page, 'share-give').click(); await by(page, 'share-row').waitFor()
  await visit(rohan, `?all&ticket=${t.row_id}`)
  await by(rohan, 'message').getByText('Please look at this').waitFor(); await by(rohan, 'shared-with-you').waitFor()
})
it('an access request: verified, approved, and its access recorded', async (page, other) => {
  const kavya = await other('kavya'), t = await make(kavya, { kind: 'access', details: { email: 'kavya@example.test', resource: 'Orders', scope: 'Read' } })
  await visit(page, `?all&ticket=${t.row_id}`)
  await by(page, 'next').click(); await fill(page, { region: 'South', evidence: 'The staff list' }); await state(page, t.row_id, 'Awaiting approval')
  await until(async () => assert.equal(await by(page, 'next').textContent(), 'Approve'), 'Approve is next')
  await by(page, 'next').click(); await by(page, 'asks-done').click(); await state(page, t.row_id, 'Approved')
  await until(async () => assert.equal(await by(page, 'next').textContent(), 'Record Access Given'), 'then the access')
  await by(page, 'next').click(); await fill(page, { reference: 'Request 12' }); await state(page, t.row_id, 'Resolved')
})
it('a comment is written and shows; a file is kept with the private details', async (page) => {
  const t = await make(page)
  await visit(page, `?all&ticket=${t.row_id}`)
  await writeComment(page, 'Looking now')
  await by(page, 'comment-submit').click()
  await page.getByText('Looking now').first().waitFor()
  // Drawn, not only there: a style of ours that reaches into the platform's parts can leave a name no width.
  const drawn = () => until(async () => assert.ok((await by(page, 'comment-author').first().boundingBox()).width > 40), 'the author can be read')
  await drawn(); await by(page, 'full').click(); await by(page, 'full-page').waitFor(); await drawn()
  await by(page, 'half').click(); await by(page, 'beside').waitFor()
  await button(page, 'Write a comment').waitFor()
  await more(page, 'Attach A File')
  await by(page, 'attachments-panel').locator('input[type=file]').setInputFiles({ name: 'proof.txt', mimeType: 'text/plain', buffer: Buffer.from('proof') })
  await page.getByText('proof.txt').first().waitFor()
  assert.equal(JSON.stringify(await ask(page, `/api/files/tickets.request/${t.row_id}`)).includes('proof.txt'), true)
})
it('typing in a comment is not lost when another ticket changes', async (page, other) => {
  const kavya = await other('kavya'), t = await make(page), o = await make(kavya)
  await visit(page, `?all&ticket=${t.row_id}`)
  await writeComment(page, 'Half a thought')
  await row(page, o.title).getByTestId('cell-status').click(); await choose(page, 'Start'); await state(page, o.row_id, 'In progress')
  await page.waitForTimeout(400)
  assert.equal(await page.getByPlaceholder(/Write a comment/).inputValue(), 'Half a thought')
})
it('a phone: cards, a ticket over the page, and nothing wider than the screen', async (page) => {
  const t = await make(page)
  await visit(page, '?all')
  await row(page, t.title).click(); await opened(page, t.title)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling')
  await by(page, 'close').click(); await by(page, 'cards').waitFor()
  await by(page, 'raise-box').fill('From a phone'); await page.keyboard.press('Enter'); await by(page, 'new-ticket').waitFor()
  await by(page, 'close').click(); await by(page, 'cards').waitFor()
}, { size: { width: 375, height: 812 } })
it('a link to a ticket that is not here says so; the old links still work', async (page) => {
  await visit(page, '?ticket=TKT-99999'); await page.getByText('This ticket is not here').waitFor()
  await visit(page, '#view=assigned'); await page.reload(); await page.getByRole('heading', { level: 1, name: 'My Tickets' }).waitFor()
})
it('a change made meanwhile is said, the words stay, and trying again goes through', async (page, other) => {
  const admin = await other('admin'), t = await make(page)
  await visit(page, `?all&ticket=${t.row_id}`)
  await by(page, 'facts').getByTestId('status').click(); await choose(page, 'Put On Hold')
  await by(page, 'field-reason').fill('Waiting for a part')
  await change(admin, t.row_id, 'set_urgent', { urgent: true })
  await by(page, 'asks-done').click()
  await page.getByText(/Somebody changed this ticket meanwhile/).first().waitFor()
  assert.equal(await by(page, 'field-reason').inputValue(), 'Waiting for a part')
  await until(async () => { await by(page, 'asks-done').click({ timeout: 500 }).catch(() => undefined); assert.equal((await now(page, t.row_id)).ticket_state, 'On hold') }, 'on hold')
  await change(page, t.row_id, 'evidence', { expected: 'a', observed: 'b', reference: 'c', observed_at: '2026-12-22T10:00:00Z', finding: 'inconclusive' })
  assert.equal((await now(page, t.row_id)).ticket_state, 'On hold', 'evidence does not take it off hold')
})
it('a changed request keeps its words when somebody changes the ticket, and overwrites only what was changed', async (page, other) => {
  const admin = await other('admin'), t = await make(page, { kind: 'quality', details: { source: 'Orders', expected: '10' } })
  await visit(page, `?all&ticket=${t.row_id}`)
  await more(page, 'Edit Request'); await by(page, 'field-source').fill('Sales')
  await change(admin, t.row_id, 'edit', { details: { expected: '12' } })
  await by(page, 'save-request').click(); await page.getByText(/Somebody changed this ticket meanwhile/).first().waitFor()
  assert.equal(await by(page, 'field-source').inputValue(), 'Sales')
  await until(async () => { await by(page, 'save-request').click({ timeout: 500 }).catch(() => undefined); const { details } = await read(page, 'detail', { row_id: t.row_id }); assert.deepEqual([details.source, details.expected], ['Sales', '12']) }, 'both kept')
})
it('what is half written is kept: a new ticket, a comment, and a change to the request, whichever way the ticket is left', async (page) => {
  const a = await make(page, { kind: 'quality' }), b = await make(page), title = name()
  await visit(page, '?all')
  await by(page, 'raise-box').fill(title); await page.keyboard.press('Enter'); await by(page, 'new-message').fill('A long story')
  await row(page, a.title).getByRole('link').click(); await opened(page, a.title)
  await by(page, 'raise-box').focus(); await page.keyboard.press('Enter')
  assert.deepEqual([await by(page, 'new-title').inputValue(), await by(page, 'new-message').inputValue()], [title, 'A long story'])
  await by(page, 'raise').click(); await opened(page, title); await by(page, 'said').getByText(/raised as/).waitFor()
  await page.waitForTimeout(500) // not the second of two quick clicks on the same row
  await row(page, a.title).getByRole('link').click(); await opened(page, a.title)
  await writeComment(page, 'Half a thought')
  const sidebar = page.locator('featherbase-sidebar'), back = async () => { await visit(page, `?all&ticket=${a.row_id}`); await opened(page, a.title) }
  page.on('dialog', (d) => { void d.accept(); throw new Error(`asked: ${d.message()}`) })
  await row(page, b.title).getByRole('link').click(); await opened(page, b.title); await back()
  await until(async () => assert.equal(await page.getByPlaceholder(/Write a comment/).inputValue(), 'Half a thought'), 'the comment is kept')
  await page.getByPlaceholder(/Write a comment/).fill('')
  await more(page, 'Edit Request'); const source = by(page, 'field-source'), kept = (way) => until(async () => assert.equal(await source.inputValue(), 'Sales'), `kept after ${way}`)
  await source.fill('Sales')
  await row(page, b.title).getByRole('link').click(); await opened(page, b.title); await row(page, a.title).getByRole('link').click(); await opened(page, a.title); await kept('another ticket')
  await sidebar.locator('[data-sidebar-item=mine]').click(); await until(async () => assert.match(page.url(), /\?mine/), 'My Tickets'); await page.goBack(); await opened(page, a.title); await kept('the sidebar, and Back')
  await page.reload(); await opened(page, a.title); await kept('a reload')
  await by(page, 'edit-request').getByRole('button', { name: 'Cancel' }).click(); await page.reload(); await opened(page, a.title); await by(page, 'message').waitFor(); assert.equal(await by(page, 'edit-request').count(), 0)
})
it('someone who has left is not offered, given a ticket or taken by a field, and stays where a ticket already names them', async (page, other) => {
  const save = (table, row) => ask(page, '/api/save_row', { table, row })
  const one = async (table, filters, ...fields) => (await ask(page, `/api/table/${encodeURIComponent(table)}?${new URLSearchParams({ filters: JSON.stringify(filters), fields: JSON.stringify(['row_id', 'updated_at', ...fields]) })}`)).data[0]
  const email = `zed-${run}@example.test`, key = `visit_${run}`.replace(/\W/g, '_')
  await save('Person', { full_name: `Zed ${run}`, email, enabled: true })
  const zed = await one('Person', [['email', '=', email]]), setting = () => one('App Setting', [['row_id', '=', 'tickets.assignees']], 'value'), before = (await setting()).value
  const assignees = async (value) => { const { row_id, updated_at } = await setting(); await save('App Setting', { row_id, updated_at, value }) }
  await save('tickets.ticket_type', { type_key: key, label: `Visit ${run}`, enabled: true, states: 'New\nDone', done_states: 'Done', details_visible_to: 'everyone' })
  const type = await one('tickets.ticket_type', [['type_key', '=', key]])
  try {
    await save('tickets.type_field', { ticket_type: type.row_id, field_name: 'visitor', label: 'Visitor', field_type: 'person', field_order: 1 })
    await save('tickets.type_field', { ticket_type: type.row_id, field_name: 'why', label: 'Why', field_type: 'text', field_order: 2 })
    await assignees(JSON.stringify([...JSON.parse(before), zed.row_id]))
    const offered = async () => (await read(page, 'session', {})).people.some((p) => p.row_id === zed.row_id)
    const kept = await make(page, { kind: key, details: { visitor: zed.row_id, why: 'Audit' } })
    const arjun = await other('arjun'), handed = await make(page), his = await make(page)
    await change(page, handed.row_id, 'edit', { assigned_to: people.arjun.row_id }); await change(page, his.row_id, 'edit', { assigned_to: zed.row_id })
    const handOver = async () => (await read(arjun, 'detail', { row_id: handed.row_id })).handOver.map((p) => p.row_id)
    assert.equal(await offered(), true); assert((await handOver()).includes(zed.row_id))
    const { row_id, updated_at } = await one('Person', [['email', '=', email]])
    await save('Person', { row_id, updated_at, enabled: false })
    assert.equal(await offered(), false)
    const still = await handOver(); assert(still.includes(people.rohan.row_id) && !still.includes(zed.row_id), 'not offered to be handed a ticket')
    // A page left open may still ask for them: the server refuses, and leaves the ticket as it was.
    await assert.rejects(change(page, handed.row_id, 'edit', { assigned_to: zed.row_id }), /cannot be given a ticket/)
    await assert.rejects(change(arjun, handed.row_id, 'hand_over', { to: zed.row_id }), /cannot be given a ticket/)
    assert.equal((await now(page, handed.row_id)).assigned_to, people.arjun.row_id)
    assert.equal((await change(page, his.row_id, 'edit', { title: name(), assigned_to: zed.row_id })).assigned_to, zed.row_id, 'a ticket they already have can still be changed')
    await assert.rejects(make(page, { kind: key, details: { visitor: zed.row_id } }), /Visitor must be one of the people offered/)
    await assert.rejects(make(page, { kind: key, details: { visitor: people.admin.row_id } }), /Visitor must be one of the people offered/)
    await change(page, kept.row_id, 'edit', { details: { why: 'Second audit' } })
    await visit(page, `?all&ticket=${kept.row_id}`)
    await by(page, 'details').getByText('Second audit').waitFor(); await by(page, 'details').getByText(`Zed ${run}`).waitFor()
    assert.equal(await one('tickets.member', []), undefined, 'no copy of a name is kept')
  } finally {
    await assignees(before)
    const { row_id, updated_at } = await one('tickets.ticket_type', [['type_key', '=', key]]); await save('tickets.ticket_type', { row_id, updated_at, enabled: false })
  }
})
it('a read that failed as the page opened is made again, without opening the page again', async (page) => {
  let refuse = true
  await page.route('**/api/app_reads/tickets/session', (route) => (refuse ? route.fulfill({ status: 503, json: { error: { message: 'Not now' } } }) : route.continue()))
  await page.goto(`${SITE}?all`); await by(page, 'try-again').waitFor()
  refuse = false; await by(page, 'try-again').click(); await by(page, 'tickets-page').waitFor()
  // Not knowing whether they manage Featherbase does not keep the tickets from them, and is asked again. The first to ask
  // is the platform's own frame, which has its own answer to a failure.
  let asked = 0, silent = true
  await page.route('**/api/whoami', (route) => (asked++ && silent ? route.fulfill({ status: 503, json: {} }) : route.continue()))
  await page.goto(`${SITE}?all`); await by(page, 'tickets-page').waitFor()
  const settings = button(page, 'More for Tickets')
  assert.equal(await settings.count(), 0)
  silent = false; await page.locator('featherbase-sidebar').locator('[data-sidebar-item=urgent]').click(); await settings.waitFor()
})

it('sort, layout, group and what is closed are there in another browser, each list its own', async (page, other) => {
  // A list with nothing in it has no Board, so there is a ticket given to this person.
  const t = await make(page); await change(page, t.row_id, 'edit', { assigned_to: people.admin.row_id })
  await visit(page, '?mine'); await by(page, 'sort-title').click(); await by(page, 'layout-board').click()
  await by(page, 'group-by').click(); await choose(page, 'Type')
  await visit(page, `?all&ticket=${t.row_id}`); await by(page, 'beside').getByTestId('close').click()
  await until(async () => assert.deepEqual(await chosen(page), { 'list.sort': { per: [['mine', { field: 'title', dir: 'asc' }]] }, 'list.layout': { per: [['mine', 'board']] }, 'list.group': { per: [['mine', 'type']] }, 'list.beside': { per: [['tickets', false]] } }), 'saved')
  const there = await other('admin')
  await row(there, t.title).waitFor(); await there.waitForTimeout(800)
  assert.equal(await by(there, 'beside').count(), 0, 'still closed')
  assert.equal(await by(there, 'board').count(), 0, 'each list has its own')
  await visit(there, '?mine'); await by(there, 'board').waitFor()
  assert.match(await by(there, 'group-by').innerText(), /Type/)
}, { who: 'admin' })
/** What each card on the page is called, from the top. */
const cardOrder = (page) => by(page, 'cards').getByTestId('row').evaluateAll((all) => all.map((r) => r.querySelector('a').textContent))
it('Cards: a third button; the open ticket on the right, groups, search, urgent marks and links, remembered', async (page, other) => {
  // This person's own list, with three of theirs in it: one urgent, one in progress.
  const word = `Cards ${Date.now().toString(36)}`, made = []
  for (const what of ['Banana', 'Cherry', 'Apple']) { const t = await make(page, { title: `${word} ${what}`, urgent: what === 'Cherry' }); await change(page, t.row_id, 'edit', { assigned_to: people.admin.row_id }); made.push(t) }
  await change(page, made[2].row_id, 'start')
  await visit(page, '?mine'); await by(page, 'table').waitFor()
  assert.deepEqual(await page.getByRole('group', { name: 'Layout' }).getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label'))), ['Table', 'Board', 'Cards'])
  await by(page, 'search').click(); await by(page, 'search-box').fill(word); await by(page, 'sort-title').click()
  await by(page, 'layout-cards').click(); await by(page, 'cards').waitFor(); await by(page, 'beside-cards').waitFor()
  assert.match(page.url(), /view=cards/)
  const sorted = ['Apple', 'Banana', 'Cherry'].map((x) => `${word} ${x}`)
  await until(async () => assert.deepEqual(await cardOrder(page), sorted), 'sorted as the table was, and searched')
  // What a card says: its number, status and, on an urgent one, the mark in its colour.
  const card = row(page, `${word} Cherry`)
  await card.getByText(made[1].row_id).waitFor(); await card.getByText('Urgent').waitFor()
  assert.equal(await row(page, `${word} Banana`).getByText('Urgent').count(), 0)
  await row(page, `${word} Apple`).getByText('In Progress').waitFor()
  assert.match(await card.getByRole('link').getAttribute('href'), new RegExp(made[1].row_id))
  // A press opens it on the right, and the arrows go through them.
  await card.getByRole('link').click(); await by(page, 'beside-cards').waitFor(); await opened(page, `${word} Cherry`)
  await page.keyboard.press('ArrowUp'); await opened(page, `${word} Banana`)
  // In groups, a card leaves out what its group already says.
  await by(page, 'group-by').click(); await choose(page, 'Status')
  const band = page.locator('[data-testid=group][aria-label="In Progress"]'); await band.getByText(`${word} Apple`).waitFor()
  assert.equal(await band.getByTestId('row').first().getByText('In Progress').count(), 0)
  await until(async () => assert.deepEqual((await chosen(page))['list.layout'], { per: [['mine', 'cards']] }), 'kept')
  const there = await other('admin'); await visit(there, '?mine'); await by(there, 'cards').waitFor(); await by(there, 'beside-cards').waitFor()
  await there.getByRole('button', { name: 'Group by Status' }).waitFor()
}, { who: 'admin' })
it('Cards are sorted from their menu, and many are picked and changed at once beside the open ticket', async (page) => {
  const word = `Picks ${Date.now().toString(36)}`, made = []
  for (const what of ['Banana', 'Cherry', 'Apple']) made.push(await make(page, { title: `${word} ${what}` }))
  await visit(page, '?all&view=cards&group=none'); await by(page, 'beside-cards').waitFor()
  await by(page, 'search').click(); await by(page, 'search-box').fill(word)
  await by(page, 'sort-by').click(); await choose(page, 'Ticket')
  await until(async () => assert.deepEqual(await cardOrder(page), ['Apple', 'Banana', 'Cherry'].map((x) => `${word} ${x}`)), 'sorted')
  await row(page, `${word} Apple`).getByTestId('pick').click(); await row(page, `${word} Cherry`).getByTestId('pick').click({ modifiers: ['Shift'] })
  await by(page, 'selection-bar').getByText('3 selected').waitFor(); await by(page, 'beside-cards').waitFor()
  await row(page, `${word} Banana`).getByTestId('pick').click()
  await press(page, 'urgency', 'Urgency'); await choose(page, 'Urgent')
  await until(async () => { const urgent = []; for (const t of made) urgent.push(Boolean((await now(page, t.row_id)).urgent)); assert.deepEqual(urgent, [false, true, true]) }, 'two of the three')
  await by(page, 'said').getByText('2 tickets marked urgent').waitFor()
})
it('a layout a link asks for is shown and not kept, also when the group is then changed', async (page) => {
  await visit(page, '?urgent&view=board'); await by(page, 'board').waitFor()
  await by(page, 'group-by').click(); await choose(page, 'Type')
  await until(async () => assert.deepEqual(await chosen(page), { 'list.group': { per: [['urgent', 'type']] } }), 'only the group')
  await visit(page, '?urgent'); await by(page, 'tickets-page').waitFor()
  assert.equal(await by(page, 'board').count(), 0)
})
/** A browser that has not seen this person, where what they chose takes four seconds to come. */
async function slowly(who) {
  const page = await as(who)
  await page.route('**/api/app_choices/tickets', async (route) => { await new Promise((r) => setTimeout(r, 4000)); await route.continue() })
  return { page, late: page.waitForResponse('**/api/app_choices/tickets') }
}
it('choices that come late change nothing once the person has begun: no ticket opens, and no Board takes the place of the table', async (page) => {
  const t = await make(page); await change(page, t.row_id, 'edit', { assigned_to: people.admin.row_id })
  await visit(page, '?mine'); await by(page, 'layout-board').click()
  await until(async () => assert.equal((await chosen(page))['list.layout']?.per[0][1], 'board'), 'saved')
  for (const list of ['?all', '?mine']) {
    const { page: slow, late } = await slowly('admin')
    try {
      await visit(slow, list); await by(slow, 'raise-box').click(); await slow.keyboard.type('A new la')
      await (await late).finished(); await slow.waitForTimeout(500); await slow.keyboard.type('ptop')
      assert.equal(await by(slow, 'beside').count(), 0); assert.equal(await by(slow, 'board').count(), 0)
      assert.equal(await by(slow, 'raise-box').inputValue(), 'A new laptop')
      if (list === '?mine') { await slow.unroute('**/api/app_choices/tickets'); await visit(slow, list); await by(slow, 'board').waitFor() }
      assert.deepEqual(slow.errors, [])
    } finally { await slow.context().close() }
  }
})
it('once a ticket is raised the lists open with their first ticket beside them again', async (page) => {
  await make(page); await visit(page, '?all'); await by(page, 'row').first().waitFor()
  await by(page, 'beside').getByTestId('close').click(); await until(async () => assert.equal((await chosen(page))['list.beside']?.per[0][1], false), 'closed')
  await by(page, 'raise-box').fill('A chair'); await by(page, 'raise-box').press('Enter'); await by(page, 'new-message').fill('For the new shelf'); await by(page, 'raise').click()
  await opened(page, 'A chair')
  await until(async () => assert.equal((await chosen(page))['list.beside']?.per[0][1], true), 'open again')
  await visit(page, '?urgent'); await visit(page, '?all'); await by(page, 'beside').waitFor()
})
it('the owner of a rule is chosen as everywhere: the same words, the same people as Assigned To, or the ticket\u2019s assignee', async (page) => {
  const key = `rules_${Date.now().toString(36)}`, type = await save(page, 'tickets.ticket_type', { type_key: key, label: `Rules ${key}`, enabled: true, states: 'New\nFixed', done_states: 'Fixed' })
  const arjun = async (row) => { const r = await ask(page, `/api/table/Person/${people.arjun.row_id}`); await save(page, 'Person', { row_id: people.arjun.row_id, updated_at: (r.data ?? r).updated_at, ...row }) }
  await arjun({ external_label: 'Consultant', external_position: 'Regional Stock and Replenishment Controller', external_company: 'Lakeside Fashions' })
  const linked = await ask(page, `/api/table/App%20Setting?${new URLSearchParams({ filters: JSON.stringify([['row_id', '=', 'tickets.linked_tables']]), fields: '["row_id","updated_at"]' })}`)
  await save(page, 'App Setting', { row_id: 'tickets.linked_tables', app: 'tickets', setting: 'linked_tables', value: '["tickets.ticket"]', ...(linked.data[0] ? { updated_at: linked.data[0].updated_at } : {}) })
  try {
    const t = await make(page, { kind: key }); await visit(page, `?all&ticket=${t.row_id}`)
    const offered = async () => { await by(page, 'person-option').first().waitFor(); await until(async () => assert.ok((await by(page, 'person-option').allInnerTexts()).some((x) => /Arjun Rao\s+\S/.test(x))), 'described'); return (await by(page, 'person-option').allInnerTexts()).filter((x) => x !== 'Nobody') }
    await by(page, 'facts').getByTestId('assign').click(); const all = await offered(); await page.keyboard.press('Escape')
    const add = async (title, choose) => {
      await button(page, 'Add A Rule').click(); const form = page.locator('#action-add-rule')
      await form.getByLabel('Table').selectOption('tickets.ticket'); await form.getByLabel('Column 1').selectOption('title'); await form.getByLabel('Operator 1').selectOption('is not blank')
      await form.getByLabel('Title').fill(title); await choose(by(form, 'person-field')); await button(form, 'Save rule').click(); await form.waitFor({ state: 'detached' })
      return (await read(page, 'detail', { row_id: t.row_id })).rules.find((r) => r.title === title)
    }
    const hers = await add('Has an owner', async (owner) => {
      assert.match(await owner.innerText(), /The ticket\u2019s assignee/); await owner.click()
      assert.deepEqual(await offered(), [...all, 'The ticket\u2019s assignee'], 'the same people')
      await by(page, 'pick-person').fill('arjun'); await page.keyboard.press('Enter'); await until(async () => assert.match(await owner.innerText(), /^Arjun Rao\s+Regional Stock/), 'chosen, and who he is')
      assert.equal(await crowded(owner), false, 'the chosen person can be read')
      await owner.click(); const his = by(page, 'person-option').filter({ hasText: 'Arjun Rao' }); await until(async () => assert.match(await his.innerText(), /Regional Stock/), 'described')
      assert.equal(await his.locator('svg').count(), 1); assert.equal(await crowded(his), false, 'the tick is beside his words'); assert.ok(await page.getByTestId('pick-menu').evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight), 'all of it is in the window'); await page.keyboard.press('Escape')
    })
    assert.equal(hers.owner, people.arjun.row_id)
    const said = by(page, 'rule-owner'); await until(async () => assert.match((await said.innerText()).replace(/\s+/g, ' '), /^Owner: Arjun Rao · Regional Stock and Replenishment Controller at Lakeside Fashions/), 'on the saved rule too'); assert.equal(await crowded(said), false, 'and it can be read')
    const none = await add('Has none', async (owner) => { await owner.click(); await by(page, 'pick-person').fill('rohan'); await page.keyboard.press('Enter'); await owner.click(); await by(page, 'person-option').filter({ hasText: 'assignee' }).click(); await until(async () => assert.match(await owner.innerText(), /assignee/), 'let go') })
    assert.equal(none.owner ?? null, null)
    const rules = by(page, 'rules')
    await button(rules, 'Table').click(); await rules.getByRole('row').filter({ hasText: 'Has an owner' }).getByText('Arjun Rao').waitFor()
    const [table, rule] = [await rules.getByRole('table').boundingBox(), await rules.getByRole('cell').nth(1).boundingBox()], whole = await rules.boundingBox()
    assert.ok(table.x + table.width <= whole.x + whole.width + 1, 'the table is as wide as its place'); assert.ok(rule.width > 150, 'and its words have room')
    await button(rules, 'Tiles').click(); await rules.getByRole('article', { name: 'Has none' }).waitFor(); assert.equal(await rules.getByRole('progressbar').count(), 2)
    await until(async () => assert.equal((await chosen(page))['rules.layout'], 'Tiles'), 'kept')
    await visit(page, `?all&ticket=${t.row_id}`); await rules.getByRole('article', { name: 'Has none' }).waitFor()
  } finally { await arjun({ external_label: null, external_position: null, external_company: null }); const r = await ask(page, `/api/table/tickets.ticket_type/${type.row_id}`), now = r.data ?? r; await save(page, 'tickets.ticket_type', { row_id: now.row_id, updated_at: now.updated_at, enabled: false }) }
})
const pickPerson = async (page, column, words) => { await by(page, `field-${column}`).click(); await by(page, 'link-search').fill(words); await by(page, 'link-option').filter({ hasText: words }).first().click() }
const says = async (page, words) => until(async () => assert.match((await by(page, 'raised').innerText()).replace(/\s+/g, ' '), words), `it says ${words}`)
it('a System Manager raises a ticket for someone else, and it says so beside the list, on the whole page and in its history', async (page, other) => {
  const title = name(), me = people.admin.full_name
  await by(page, 'raise-box').fill(title); await page.keyboard.press('Enter')
  assert.equal(await by(page, 'field-raiser').inputValue(), '', 'for yourself, unless said')
  await pickPerson(page, 'raiser', 'Kavya')
  await by(page, 'new-message').fill('Her screen flickers'); await by(page, 'raise').click()
  await opened(page, title); await by(page, 'said').getByText(/raised as FT-\d+ for Kavya/).waitFor()
  await says(page, new RegExp(`^Raised by ${me} for Kavya`))
  const id = await row(page, title).getAttribute('data-row')
  assert.equal((await now(page, id)).owner, people.kavya.row_id)
  await by(page, 'support-only').locator('summary').click(); await by(page, 'timeline').getByText(/raised it for Kavya/).waitFor()
  await by(page, 'full').click(); await until(async () => assert.match((await by(page, 'raiser').innerText()).replace(/\s+/g, ' '), new RegExp(`${me} for Kavya`)), 'the whole page says so')
  const kavya = await other('kavya'); await visit(kavya, `?raised&ticket=${id}`); await opened(kavya, title)
  await by(kavya, 'message').getByText('Her screen flickers').waitFor(); await says(kavya, new RegExp(`^Raised by ${me} for Kavya`))
  await by(kavya, 'what-was-done').locator('summary').click(); await by(kavya, 'timeline').getByText(/raised it for Kavya/).waitFor()
})
it('a System Manager changes who raised a ticket, with a reason, from "…"', async (page, other) => {
  const t = await make(page)
  await visit(page, `?all&ticket=${t.row_id}`); await says(page, new RegExp(`^Raised by ${people.admin.full_name} \\d`))
  await more(page, 'Change Who Raised It')
  await by(page, 'field-reason').fill('It is hers')
  assert.equal(await by(page, 'asks-done').isDisabled(), true, 'not without a person')
  await pickPerson(page, 'new_raiser', 'Kavya'); await by(page, 'asks-done').click()
  await says(page, new RegExp(`^Raised by ${people.admin.full_name} for Kavya`))
  assert.equal((await now(page, t.row_id)).owner, people.kavya.row_id)
  await by(page, 'support-only').locator('summary').click(); await by(page, 'timeline').getByText('It is hers').waitFor()
  const kavya = await other('kavya'); await visit(kavya, `?raised&ticket=${t.row_id}`); await by(kavya, 'message').getByText('Please look at this').waitFor()
})
it('nobody else is offered either: not support, and not whoever raised it', async (page, other) => {
  const kavya = await other('kavya'), t = await make(kavya)
  for (const p of [page, kavya]) {
    await visit(p, `?all&ticket=${t.row_id}`); await by(p, 'message').waitFor(); await by(p, 'actions').getByTestId('more').click(); await p.getByRole('menuitem', { name: 'Attach A File', exact: true }).waitFor()
    assert.equal(await p.getByRole('menuitem', { name: 'Change Who Raised It', exact: true }).count(), 0); await p.keyboard.press('Escape')
    await by(p, 'raise-box').fill('A chair'); await p.keyboard.press('Enter'); await by(p, 'new-message').waitFor(); assert.equal(await by(p, 'field-raiser').count(), 0)
    await assert.rejects(change(p, t.row_id, 'change_raiser', { new_raiser: people.arjun.row_id, reason: 'x' }), /Only a System Manager/)
    await assert.rejects(make(p, { raiser: people.arjun.row_id }), /Only a System Manager/)
  }
}, { who: 'meera' })
const mailsAbout = async (page, id) => (await ask(page, `/api/table/Email%20Queue?${new URLSearchParams({ filters: JSON.stringify([['reference_name', '=', id]]), fields: JSON.stringify(['subject', 'body', 'recipient']) })}`)).data
it('resolving somebody else\u2019s ticket tells them by email, and the page says they are told, not how', async (page, other) => {
  const kavya = await other('kavya'), t = await make(kavya), mine = await make(page)
  await visit(page, `?all&ticket=${t.row_id}`); await by(page, 'next').click(); await state(page, t.row_id, 'In progress')
  assert.deepEqual(await mailsAbout(page, t.row_id), [], 'starting it tells nobody')
  await until(async () => assert.equal(await by(page, 'next').textContent(), 'Resolve'), 'Resolve is next')
  await by(page, 'next').click(); await fill(page, { reason: 'Mended it', reference: 'The office' })
  await by(page, 'said').getByText(`"${t.title}" is Resolved, and Kavya Iyer is told`).waitFor()
  const [mail] = await until(async () => { const all = await mailsAbout(page, t.row_id); assert.equal(all.length, 1); return all }, 'one email')
  assert.equal(mail.recipient, 'kavya@tickets.example.test'); assert.equal(mail.subject, `Resolved: ${t.title}`)
  assert.match(mail.body, /What was asked:\nPlease look at this/); assert.ok(mail.body.includes(`/tickets/?ticket=${t.row_id}`), mail.body); assert.match(mail.body, /reopen it/)
  await visit(page, `?all&ticket=${mine.row_id}`); await by(page, 'facts').getByTestId('status').click(); await choose(page, 'Resolve'); await fill(page, { reason: 'Done', reference: 'Here' })
  await until(async () => assert.equal((await by(page, 'said').innerText()).split('\n')[0], `"${mine.title}" is Resolved`), 'nobody is told of my own')
  assert.deepEqual(await mailsAbout(page, mine.row_id), [])
  const more = [await make(kavya), await make(page)]
  await visit(page, '?all'); for (const x of more) await row(page, x.title).getByTestId('pick').click()
  await by(page, 'resolve').click(); await fill(page, { reason: 'Done together', reference: 'The report' })
  await by(page, 'said').getByText('2 tickets resolved, and Kavya Iyer is told').waitFor()
  assert.deepEqual([(await mailsAbout(page, more[0].row_id)).length, (await mailsAbout(page, more[1].row_id)).length], [1, 0])
})
it('assigning a ticket says that they are told, not how', async (page) => {
  const t = await make(page)
  await visit(page, `?all&ticket=${t.row_id}`); await by(page, 'facts').getByTestId('assign').click(); await by(page, 'pick-person').fill('arj'); await page.keyboard.press('Enter'); await yes(page, /^Assign to Arjun Rao/)
  await by(page, 'said').getByText(/assigned to Arjun Rao, and told/).waitFor(); assert.doesNotMatch(await by(page, 'said').innerText(), /email/)
})
/** Every one of `who`, where they are named in `scope`: a link to them that looks like one, or plain words where the platform says this person may not open them. */
const named = async (page, scope, ...who) => {
  const { people: said } = await ask(page, '/api/people/labels', { ids: who.map((w) => people[w].row_id) })
  for (const w of who) await until(async () => {
    const one = scope.locator(`[data-table=Person][data-row="${people[w].row_id}"]`).first()
    assert.equal(await one.getAttribute('data-record-link'), said[people[w].row_id]?.can_open ? 'link' : 'text', w)
    if (said[people[w].row_id]?.can_open) assert.equal(await one.evaluate((e) => getComputedStyle(e).color === getComputedStyle(e.parentElement).color), false, `${w} looks like a link`)
  }, `${w} is named`)
  return who.filter((w) => said[people[w].row_id]?.can_open).length
}
it('everybody a ticket names is a link to them: who raised it, for whom, and in what was done', async (page, other) => {
  const t = await make(page, { raiser: people.kavya.row_id }); await change(page, t.row_id, 'edit', { assigned_to: people.arjun.row_id })
  const kavya = await other('kavya')
  for (const [p, fold] of [[page, 'support-only'], [kavya, 'what-was-done']]) {
    await visit(p, `?all&ticket=${t.row_id}`); const links = await named(p, by(p, 'raised'), 'admin', 'kavya'); if (p === page) assert.equal(links, 2)
    await by(p, fold).locator('summary').click(); await named(p, by(p, 'timeline').first(), 'admin', 'kavya')
    await by(p, 'full').click(); await named(p, by(p, 'raiser'), 'admin', 'kavya')
  }
  await visit(page, `?all&ticket=${t.row_id}`); await by(page, 'support-only').locator('summary').click(); await named(page, by(page, 'timeline').first(), 'arjun')
  await by(page, 'raised').getByRole('link', { name: 'Kavya Iyer' }).click(); await until(async () => assert.ok(page.url().includes(people.kavya.row_id), page.url()), 'it opens her')
})
it('support writes a public update and changes it; whoever raised the ticket reads it, there and in the email', async (page, other) => {
  const kavya = await other('kavya'), t = await make(kavya), menu = async (p) => { await by(p, 'message').waitFor(); await by(p, 'actions').getByTestId('more').click(); await p.getByRole('menuitem', { name: 'Attach A File', exact: true }).waitFor(); return p.getByRole('menuitem', { name: /Public Update/ }).allInnerTexts() }
  await visit(kavya, `?all&ticket=${t.row_id}`); assert.deepEqual(await menu(kavya), [], 'not for whoever raised it'); await kavya.keyboard.press('Escape')
  await assert.rejects(change(kavya, t.row_id, 'edit', { public_update: 'Mine' }), /Only support/)
  await visit(page, `?all&ticket=${t.row_id}`); assert.deepEqual(await menu(page), ['Write A Public Update']); await choose(page, 'Write A Public Update')
  await fill(page, { public_update: 'The part is ordered.\nIt comes on Friday.' })
  await until(async () => assert.equal(await by(page, 'public-update').locator('p').innerText(), 'The part is ordered.\nIt comes on Friday.'), 'it shows')
  assert.deepEqual(await menu(page), ['Change The Public Update']); await choose(page, 'Change The Public Update')
  assert.equal(await by(page, 'field-public_update').inputValue(), 'The part is ordered.\nIt comes on Friday.', 'from what it says')
  await fill(page, { public_update: 'The part is here' }); await until(async () => assert.equal((await now(page, t.row_id)).public_update, 'The part is here'), 'changed')
  await visit(kavya, `?raised&ticket=${t.row_id}`); await by(kavya, 'public-update').getByText('The part is here').waitFor()
  await by(kavya, 'updates').locator('summary').click(); await by(kavya, 'updates').getByText('It comes on Friday').waitFor()
  await change(page, t.row_id, 'start'); await change(page, t.row_id, 'resolve', { reason: 'Fitted', reference: 'The office' })
  const [mail] = await until(async () => { const all = await mailsAbout(page, t.row_id); assert.equal(all.length, 1); return all }, 'one email'); assert.match(mail.body, /Public update:\nThe part is here/)
})
it('the page says somebody is told only when an email goes to them', async (page, other) => {
  const get = async (table, id) => { const r = await ask(page, `/api/table/${table}/${id}`); return r.data ?? r }
  const set = async (table, id, values) => save(page, table, { row_id: id, updated_at: (await get(table, id)).updated_at, ...values })
  const someone = async (what) => (await save(page, 'Person', { full_name: `${what} ${run}`, email: `${what.toLowerCase()}-${run}@example.test`, enabled: true })).row_id
  const left = await someone('Left'), mute = await someone('Mute'), kavya = people.kavya.row_id, key = `ends_${run}`.replace(/\W/g, '_')
  const type = await save(page, 'tickets.ticket_type', { type_key: key, label: `Ends ${run}`, enabled: true, states: 'New\nRefused', done_states: 'Refused', details_visible_to: 'everyone' })
  const mine = async (raiser, more = {}) => make(page, { raiser, ...more })
  const saidOnce = async (t, want) => { await visit(page, `?all&ticket=${t.row_id}`); await by(page, 'facts').getByTestId('status').click(); await choose(page, 'Resolve'); await fill(page, { reason: 'Done', reference: 'Here' }); await until(async () => assert.equal((await by(page, 'said').innerText()).split('\n')[0], `"${t.title}" is Resolved${want}`), 'what it says'); assert.equal((await mailsAbout(page, t.row_id)).length, want ? 1 : 0) }
  try {
    const gone = await mine(left), unreached = await mine(mute), handed = await make(page)
    await set('Person', left, { enabled: false }); await set('Person', mute, { email: null })
    await saidOnce(gone, ''); await saidOnce(unreached, ''); await saidOnce(await mine(kavya), ', and Kavya Iyer is told')
    const several = async (all, want) => { await visit(page, '?all'); for (const x of all) await row(page, x.title).getByTestId('pick').click(); await press(page, 'resolve', 'Resolve'); await fill(page, { reason: 'Together', reference: 'Here' }); await until(async () => assert.equal((await by(page, 'said').innerText()).split('\n')[0], want), want) }
    const refused = [await mine(kavya, { kind: key }), await mine(kavya, { kind: key })]
    await several(refused, '2 tickets resolved'); for (const t of refused) assert.deepEqual(await mailsAbout(page, t.row_id), [])
    await several([await mine(kavya), await mine(people.arjun.row_id), await mine(mute)], '3 tickets resolved, and Arjun Rao and Kavya Iyer are told')
    // Meera is support and may not read anyone's email address. The site answers whether an email goes to them, and no more: the
    // built-in Administrator is sent nothing, and Kavya is.
    const meera = await other('meera')
    for (const [t, sent, told] of [[await make(page), 0, ''], [await mine(kavya), 1, ', and Kavya Iyer is told']]) {
      await visit(meera, `?all&ticket=${t.row_id}`); await by(meera, 'facts').getByTestId('status').click(); await choose(meera, 'Resolve'); await fill(meera, { reason: 'Done', reference: 'Here' })
      await until(async () => assert.equal((await by(meera, 'said').innerText()).split('\n')[0], `"${t.title}" is Resolved${told}`), 'what is so'); assert.equal((await mailsAbout(page, t.row_id)).length, sent)
    }
    await visit(page, `?all&ticket=${handed.row_id}`); await more(page, 'Change Who Raised It'); await by(page, 'asks').getByText('Besides support, whoever it is assigned to, is named on it, or it is shared with can still read it.').waitFor()
  } finally { await set('tickets.ticket_type', type.row_id, { enabled: false }) }
})
it('whoever can use the Admin opens a ticket there from the last line of its More menu, and comes back to it', async (page) => {
  const t = await make(page), menu = page.getByRole('menu', { name: 'More' }), way = menu.getByRole('link', { name: 'Open in Featherbase', exact: true }), inAdmin = `/featherbase/admin/table/tickets.ticket/row/${t.row_id}`
  const press = async () => { await by(page, 'message').waitFor(); await by(page, 'actions').getByTestId('more').click(); await way.waitFor() }
  await visit(page, `?all&ticket=${t.row_id}`)
  for (const at of ['beside', 'full-page']) {
    if (at === 'full-page') await by(page, 'full').click()
    await press(); assert.equal(await page.getByText('Open in Featherbase').count(), 1, 'nowhere but in the menu'); assert.equal(await way.getAttribute('href'), `${inAdmin}?in_admin=1`)
    assert.equal((await menu.locator('button,a').allTextContents()).at(-1).trim(), 'Open in Featherbase', 'it is the last')
    await page.keyboard.press('ArrowUp'); assert.equal(await way.evaluate((e) => e === document.activeElement), true, 'the arrows reach it'); await page.keyboard.press('Escape'); await menu.waitFor({ state: 'detached' })
  }
  // The Admin keeps its own word of who is signed in, which these tests' ready-made sign-in lacks.
  const { token } = await (await page.request.post(new URL('/api/login', SITE).href, { data: { usr: 'Administrator', pwd: 'admin' } })).json()
  await page.evaluate((t) => localStorage.setItem('fc_token', t), token)
  await press(); const [tab] = await Promise.all([page.context().waitForEvent('page'), way.click({ modifiers: ['ControlOrMeta'] })])
  await tab.getByTestId('form-view').waitFor(); assert.ok(tab.url().includes(inAdmin), tab.url()); await tab.close()
  await opened(page, t.title); await menu.waitFor({ state: 'detached' })
  await press(); await way.click(); await page.getByTestId('form-view').waitFor(); assert.ok(page.url().includes(inAdmin), page.url())
  await page.reload(); await page.getByTestId('form-view').waitFor(); assert.ok(page.url().includes(inAdmin), 'it stays there')
  await page.goBack(); await opened(page, t.title)
})
