// Nila's pages stay open while the site is updated (#1960): she reads, types and opens things before, during and after, and
// nothing she sees is a developer's word or a wrong refusal. Only a real browser has what this is about: pages made of
// files that are gone afterwards, a server that stops and another that starts, a page that loads itself again.
//
// why raw: tabs, the browser's own question before a page is left, and what script a page is made of have no word in the
// Session.
//
// What the server answers is tested in apps/server/test/scenarios/open-pages-after-an-update.test.ts; when a page asks and
// when it loads by itself, in apps/web/test/scenarios/open-pages-after-an-update.test.tsx.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { SIDEBAR_ROWS_EVENT, SIDEBAR_ROWS_GLOBAL } from '../../../packages/shared/src/app-sidebar'
import { withOpenRecord } from '../../../packages/shared/src/open-record'
import { ADMIN, ensureApp, ensurePerson, expect, tour, type Person } from './tour'

const NILA: Person = { user: 'nila@errands.example', password: 'tour-nila-pw', fullName: 'Nila Rao' }
const REPO = fileURLToPath(new URL('../../..', import.meta.url)), DIST = join(REPO, 'apps/web/dist')
const PORT = Number(process.env.TOUR_PORT ?? 8040) + 1, ORIGIN = `http://localhost:${PORT}`
const JUST_UPDATED = 'The site was just updated. Load the page again to go on.', WAITS = 'The site is being updated. Back in a moment.'

// An update stops one server and starts another, so this tour runs its own, on a database of its own.
tour.skip(Boolean(process.env.TOUR_URL), 'this tour updates the site it runs on')
tour.use({ baseURL: ORIGIN })

const scratch = mkdtempSync(join(tmpdir(), 'featherbase-update-'))
const NOW = join(REPO, 'test-apps/errands'), NEXT = join(scratch, 'errands')
const env = (apps: string[] = [NOW], port = PORT) => {
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/featherbase')
  url.pathname = `${url.pathname.replace(/_(test|e2e)$/, '')}_update_tours_e2e`
  return { ...process.env, DATABASE_URL: url.toString(), PORT: String(port), FEATHERBASE_ENV: 'test', PREAUTH_LOGIN_MAX: '10000', FEATHERBASE_APP_PATHS: JSON.stringify(apps) }
}
const running = new Set<ChildProcess>()
/** A server with these versions of the app, once it answers. Returns how to stop it. */
async function serve(apps: string[], port = PORT): Promise<() => Promise<void>> {
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: join(REPO, 'apps/server'), env: env(apps, port), stdio: 'ignore' })
  running.add(server)
  const stop = async () => {
    running.delete(server)
    const gone = new Promise((resolve) => server.once('exit', resolve))
    if (server.kill('SIGTERM')) await gone
  }
  await expect.poll(() => fetch(`http://localhost:${port}/api/ping`).then((r) => r.ok, () => false), { timeout: 60_000 }).toBe(true)
  return stop
}

/** The next version of the app: one more column. */
function nextErrands() {
  cpSync(NOW, NEXT, { recursive: true })
  const file = join(NEXT, 'featherbase.json'), manifest = JSON.parse(readFileSync(file, 'utf8'))
  const column = { column_name: 'due', label: 'Due', column_type: 'Date' }
  manifest.tables[0].columns.push(column)
  manifest.migrations = [{ id: 'add_due', fromVersion: manifest.version, toVersion: '1.0.0', operations: [{ kind: 'addColumn', table: 'errands.errand', column }] }]
  writeFileSync(file, JSON.stringify({ ...manifest, version: '1.0.0' }))
}
/** The next version of the platform's pages: a build of changed code names every file anew, and the old names are gone. */
function nextPages() {
  const assets = join(DIST, 'assets'), scripts = readdirSync(assets).filter((file) => /\.(js|css)$/.test(file))
  const renamed = new Map(scripts.map((file) => [file, file.replace(/\.(js|css)$/, '_2.$1')]))
  const names = new RegExp(scripts.map((file) => file.replace(/[.$]/g, '\\$&')).join('|'), 'g')
  for (const file of [join(DIST, 'index.html'), join(DIST, 'featherbase/bar.js'), ...scripts.map((name) => join(assets, name))])
    writeFileSync(file, readFileSync(file, 'utf8').replace(names, (name) => renamed.get(name)!))
  for (const [was, is] of renamed) renameSync(join(assets, was), join(assets, is))
}

/** What she may leave unfinished on an app's page that the page can't know of: a box of the app's own, and how she fills
 *  it. Each stays on screen, or in the app's hands, while she goes from page to page of the app. */
const UNFINISHED: Record<string, { box: string; fill: (page: Page) => Promise<unknown>; guard?: boolean }> = {
  'words in a box of its own': { box: '<textarea id="own"></textarea>', fill: (page) => page.locator('#own').pressSequentially('Call the depot') },
  'words in a frame': { box: '<iframe title="Plan" srcdoc="<textarea></textarea>"></iframe>', fill: (page) => page.frameLocator('iframe').locator('textarea').pressSequentially('Call the depot') },
  'the words of a step already passed': { box: '<input id="own">', fill: async (page) => { await page.locator('#own').pressSequentially('Call the depot'); await page.locator('#own').evaluate((box) => box.remove()) } },
  'words in a box of plain text': { box: '<div id="own" contenteditable="plaintext-only" style="height:2em"></div>', fill: (page) => page.locator('#own').pressSequentially('Call the depot') },
  'a file not sent yet': { box: '<input id="own" type="file">', fill: (page) => page.locator('#own').setInputFiles({ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }) },
  'a tick': { box: '<input id="own" type="checkbox">', fill: (page) => page.locator('#own').check() },
  'a choice from a list': { box: '<select id="own"><option>North</option><option>South</option></select>', fill: (page) => page.locator('#own').selectOption('South') },
  // The browser asks here, as the page told it to in the way pages used to.
  'a form that says so itself': { box: '<button id="own">Write</button>', guard: true, fill: async (page) => { await page.locator('#own').click(); await page.evaluate(() => { window.addEventListener('beforeunload', (event) => { event.returnValue = 'You have unsaved changes' }) }) } },
}

let stopFirst: () => Promise<void>
tour.beforeAll(async () => {
  cpSync(DIST, join(scratch, 'dist'), { recursive: true })
  nextErrands()
  for (const step of ['e2e:reset', 'migrate']) execFileSync('pnpm', ['--filter', 'server', step], { cwd: REPO, env: env(), stdio: 'ignore' })
  stopFirst = await serve([NOW])
})
tour.afterAll(async () => {
  for (const server of running) server.kill('SIGTERM')
  rmSync(DIST, { recursive: true, force: true })
  cpSync(join(scratch, 'dist'), DIST, { recursive: true })
  rmSync(scratch, { recursive: true, force: true })
})

tour('Nila keeps working while the site is updated', async ({ story, request, context }) => {
  await ensureApp(request, 'errands', { 'errands.errand': [{ title: 'Order the racks', stage: 'To Do' }, { title: 'Fix the gate', stage: 'To Do' }] })
  await ensurePerson(request, { ...NILA, roles: ['System Manager', 'Errand Runner'] })
  const { token } = await (await request.post('/api/login', { data: { usr: ADMIN.user, pwd: ADMIN.password } })).json() as { token: string }
  const ask = async (path: string, data: object, port = PORT) => {
    const answer = await request.post(`http://localhost:${port}${path}`, { headers: { Authorization: `Bearer ${token}` }, data })
    expect(answer.ok(), `${path}: ${await answer.text()}`).toBe(true)
    return await answer.json() as { planId: string }
  }
  const s = await story(NILA)
  const errands = s.page, people = await context.newPage(), errandsInAdmin = await context.newPage(), opened = await context.newPage()
  const waiting = (page: Page) => page.locator('featherbase-updating')
  const notice = (page: Page) => page.getByTestId('site-updated')
  /** The script the page is made of. */
  const madeOf = (page: Page) => page.evaluate(() => document.querySelector('script[type=module][src^="/assets/"], script[src^="/featherbase/bar.js"]')!.getAttribute('src'))
  const notes = errands.locator('featherbase-record [data-field=notes]')
  let before = '', adminBefore = ''
  /** A page of the app, which says that it follows its address. */
  const followsItsAddress = async (box: string) => {
    const page = await context.newPage()
    await page.goto('/errands/')
    await expect(page.getByText('Order the racks').first()).toBeVisible()
    await page.evaluate(([all, event, html]) => {
      const rows = { followsAddress: true, sections: [{ id: 'days', items: [{ label: 'Tomorrow', address: '?day=tomorrow', icon: 'list' }] }] }
      Object.assign(window, { [all!]: rows })
      window.dispatchEvent(new CustomEvent(event!, { detail: rows }))
      document.body.insertAdjacentHTML('beforeend', `<section style="position:fixed;right:1rem;bottom:1rem;z-index:5">${html}</section>`)
    }, [SIDEBAR_ROWS_GLOBAL, SIDEBAR_ROWS_EVENT, box])
    return { page, was: (await madeOf(page))! }
  }
  /** She comes back to the tab after this long. */
  const backAfter = async (page: Page, minutes: number) => {
    await page.bringToFront()
    const turn = (to: string) => page.evaluate((state) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
      document.dispatchEvent(new Event('visibilitychange'))
    }, to)
    await turn('hidden')
    // Playwright's own clock is the whole browser's, and keeps the errors a page throws from it.
    await page.evaluate((by) => { const now = Date.now; Date.now = () => now() + by }, minutes * 60_000)
    await turn('visible')
  }
  const unfinished: [string, Awaited<ReturnType<typeof followsItsAddress>>][] = []
  let nothing!: Awaited<ReturnType<typeof followsItsAddress>>, untouched!: typeof nothing

  await s.chapter('Her pages are open', 60_000, async () => {
    await s.step('She is writing a note on an errand', async () => {
      await s.session.visit(withOpenRecord('/errands/', { table: 'errands.errand', row: 'ERR-001' })).clickButton('Edit')
      await notes.fill('Ask for the grey ones')
      before = (await madeOf(errands))!
    })
    await s.step('The people are open in another tab', async () => {
      await people.goto('/featherbase/admin/table/Person')
      await expect(people.getByText('Nila Rao').first()).toBeVisible()
      adminBefore = (await madeOf(people))!
    })
    await s.step('She has begun things in other tabs', async () => {
      for (const [what, { box, fill }] of Object.entries(UNFINISHED)) {
        const tab = await followsItsAddress(box)
        await fill(tab.page)
        unfinished.push([what, tab])
      }
      nothing = await followsItsAddress(''); untouched = await followsItsAddress('')
    })
  })

  await s.expecting([/: 503 from /, /: request failed: /], async () => {
    await s.chapter('The site is being updated', 60_000, async () => {
      // The release works on the database beside the server people are using.
      const released = await serve([NOW, NEXT], PORT + 1)
      const { planId } = await ask('/api/preview_app_upgrade', { name: 'errands', version: '1.0.0' }, PORT + 1)
      await ask('/api/upgrade_app', { name: 'errands', version: '1.0.0', planId }, PORT + 1)
      await ask('/api/activate_app_upgrade', { name: 'errands', version: '1.0.0' }, PORT + 1)
      await released()
      await s.step('The errands, opened in the Admin now, wait and say so; the rest of the Admin works', async () => {
        await people.reload()
        await expect(people.getByText('Nila Rao').first()).toBeVisible()
        await errandsInAdmin.goto('/featherbase/admin/table/errands.errand/row/ERR-002')
        await expect(waiting(errandsInAdmin)).toContainText(WAITS)
        await expect(errandsInAdmin.locator('body')).not.toContainText(/can.t|upgraded|current client/i)
      })
      await s.step('The app, opened now, says it will be back', async () => {
        await opened.goto('/errands/')
        await expect(opened.getByRole('heading', { name: 'Back in a moment' })).toBeVisible()
      })
      await s.step('The server stops, and another starts with the new version', async () => {
        await stopFirst()
        nextPages()
        await serve([NEXT])
      })
      await s.step('What waited is there, and what she opened opens by itself', async () => {
        await expect(waiting(errandsInAdmin)).toHaveCount(0)
        await expect(errandsInAdmin.locator('[data-field=title]')).toHaveValue('Fix the gate')
        await expect(opened.getByText('Order the racks').first()).toBeVisible()
        await expect(notice(opened)).toHaveCount(0)
      })
    })
  })

  await s.chapter('She goes on writing', 30_000, async () => {
    await s.step('Her save is refused in plain words, with the way on beside it', async () => {
      const record = errands.locator('featherbase-record')
      await record.getByRole('button', { name: 'Save', exact: true }).click()
      await expect(record.getByTestId('save-refusal')).toContainText(JUST_UPDATED)
      await expect(notice(errands)).toContainText(JUST_UPDATED)
    })
    await s.step('Loading again asks first, and staying keeps her words', async () => {
      errands.once('dialog', (dialog) => void dialog.dismiss())
      await notice(errands).getByRole('button', { name: 'Load Again' }).click()
      await expect(notes).toHaveValue('Ask for the grey ones')
      expect(await madeOf(errands)).toBe(before)
    })
    await s.step('Once she has them, the page is the new version', async () => {
      errands.once('dialog', (dialog) => void dialog.accept())
      await notice(errands).getByRole('button', { name: 'Load Again' }).click()
      await expect.poll(() => madeOf(errands).catch(() => before)).not.toBe(before)
      await expect(errands.getByText('Order the racks').first()).toBeVisible()
      await expect(notice(errands)).toHaveCount(0)
    })
  })

  await s.chapter('She goes back to the people', 30_000, async () => {
    await s.step('The tab says so, and leaves the list as it is', async () => {
      await people.bringToFront()
      await people.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await expect(notice(people)).toContainText(JUST_UPDATED)
      expect(await madeOf(people)).toBe(adminBefore)
    })
    await s.step('The next page she opens is the new version', async () => {
      await people.getByRole('link', { name: 'Nila Rao' }).first().click()
      await expect.poll(() => madeOf(people).catch(() => adminBefore)).not.toBe(adminBefore)
      await expect(notice(people)).toHaveCount(0)
    })
  })

  await s.chapter('What she had begun is never lost unasked', 90_000, async () => {
    const tomorrow = (page: Page) => page.getByRole('link', { name: /Tomorrow/ }).click()
    for (const [what, { page, was }] of unfinished)
      await s.step(`With ${what}, nothing loads by itself, and the button asks`, async () => {
        await backAfter(page, 60)
        await expect(notice(page)).toContainText(JUST_UPDATED)
        await tomorrow(page)
        await expect(page).toHaveURL(/day=tomorrow/)
        expect(await madeOf(page)).toBe(was)
        const button = notice(page).getByRole('button', { name: 'Load Again' })
        if (UNFINISHED[what]!.guard) {
          const asked = page.waitForEvent('dialog')
          await Promise.all([asked.then((dialog) => dialog.dismiss()), button.click()])
        } else {
          await button.click()
          const question = page.getByRole('alertdialog', { name: 'Load the page again?' }), stay = question.getByRole('button', { name: 'Stay' })
          // It holds the keyboard: Tab goes round its two answers and never to the page behind.
          await expect(stay).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(question.getByRole('button', { name: 'Load Again' })).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(stay).toBeFocused()
          await page.keyboard.press('Escape')
          await expect(question).toHaveCount(0)
        }
        expect(await madeOf(page)).toBe(was)
        await page.close()
      })
    await s.step('With nothing begun, the next page of the app is the new version', async () => {
      await backAfter(nothing.page, 1)
      await expect(notice(nothing.page)).toBeVisible()
      await tomorrow(nothing.page)
      await expect.poll(() => madeOf(nothing.page).catch(() => nothing.was)).not.toBe(nothing.was)
    })
    await s.step('And so is a page she had not touched, an hour later', async () => {
      await backAfter(untouched.page, 60)
      await expect.poll(() => madeOf(untouched.page).catch(() => untouched.was)).not.toBe(untouched.was)
    })
  })

  await s.expecting([/: page error: /], async () => {
    await s.chapter('A page breaks', 40_000, async () => {
      await s.step("The Admin's says so, and offers to load again", async () => {
        // why pretend server: an answer the page's code can't draw stands for data newer than the page.
        await people.route('**/api/table/errands.errand:meta*', async (route) => {
          const answer = await route.fetch()
          await route.fulfill({ response: answer, json: { ...await answer.json(), columns: [null] } })
        })
        await people.goto('/featherbase/admin/table/errands.errand/row/ERR-001')
        await expect(people.getByText('This page stopped working')).toBeVisible()
        await expect(people.locator('body')).not.toContainText(/Minified|Something went wrong/)
        await people.unrouteAll()
        await people.getByRole('button', { name: 'Load Again' }).click()
        await expect(people.locator('[data-field=title]')).toHaveValue('Order the racks')
      })
      await s.step("So does an app's", async () => {
        await opened.route('**/errands/main.js*', async (route) => {
          const answer = await route.fetch()
          await route.fulfill({ response: answer, body: `${await answer.text()}\nsetTimeout(() => { document.getElementById('root').remove(); undefined.drawn })` })
        })
        await opened.reload()
        await expect(opened.getByText('This page stopped working.')).toBeVisible()
        await opened.unrouteAll()
        await opened.getByRole('button', { name: 'Load Again' }).click()
        await expect(opened.getByText('Order the racks').first()).toBeVisible()
      })
    })
  })
})
