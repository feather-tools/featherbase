// #2034: looks at a prototype the way a person would, in a headless browser, for tools/prototype.mjs.
//   node scripts/prototype-look.mjs <web address> <api address> <page path> <folder for pictures> [--states] [--record <file>]
// It signs in as the local Administrator, opens the page (in each state with --states), saves a picture of each, and
// fails when the page logs an error. --record also writes what the server answered, for the one-file copy.
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [web, api, path, folder, ...flags] = process.argv.slice(2)
const states = flags.includes('--states') ? ['populated', 'empty', 'loading', 'failed', 'no-access'] : ['populated']
const record = flags.includes('--record') ? flags[flags.indexOf('--record') + 1] : undefined

const login = await (await fetch(`${api}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usr: 'Administrator', pwd: 'admin' }) })).json()
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) })
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
// The session as the sign-in page stores it (src/lib/api.ts, rememberLogin).
await context.addInitScript(([token, user]) => {
  if (!localStorage.getItem('fc_token')) { localStorage.setItem('fc_token', token); localStorage.setItem('fc_user', user) }
}, [login.token, JSON.stringify({ ...login.user, apps: login.apps })])
const page = await context.newPage()
const errors = []
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text().slice(0, 400)) })
page.on('pageerror', (error) => errors.push(String(error).slice(0, 400)))
const answers = []
page.on('response', async (response) => {
  const at = new URL(response.url())
  if (!record || !at.pathname.startsWith('/api/')) return
  const body = await response.json().catch(() => null)
  answers.push({ method: response.request().method(), path: at.pathname + at.search, status: response.status(), body })
})

mkdirSync(folder, { recursive: true })
const shots = []
for (const state of states) {
  const address = new URL(path, web)
  if (state !== 'populated') address.searchParams.set('state', state)
  await page.goto(address.href)
  // A quiet network is waited for but not required: the site keeps a live connection open, so on a busy machine it
  // may never come. What is required is below: the state the page says it drew.
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
  // A platform prototype says which state it drew; an app's page is simply waited for.
  if (states.length > 1) await page.waitForSelector(`[data-prototype-state="${state}"]`, { timeout: 15_000 })
  await page.waitForTimeout(400)
  const shot = join(folder, `${state}.png`)
  await page.screenshot({ path: shot })
  shots.push(shot)
  if (state === 'populated' && record)
    {
    // The sign-in token stays out of a file that is sent to people: the copy never asks a server, so any word will do.
    const storage = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)))
    if ('fc_token' in storage) storage.fc_token = 'recorded'
    writeFileSync(record, JSON.stringify({ path, storage, answers }))
  }
}
await browser.close()
console.log(JSON.stringify({ errors, shots }))
process.exit(errors.length ? 1 : 0)
