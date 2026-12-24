// A page of an installed app that keeps one choice with useSavedChoice (#1800), against the in-process server. The page
// is the app's as the platform serves it: the bar's element names the app, and the calls are the kit's own page client.
import { join, resolve } from 'node:path'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { TestClient } from 'feather-testing-postgres'
import { forgetPlatformReads, pageCalls, platformCallsForThisPage, signPageCallsAs, useSavedChoice } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { adminCalls } from '../src/lib/api'
import { expect } from './pg-test'

export const LAYOUTS = ['List', 'Table', 'Tiles'] as const

export async function installApps(admin: TestClient, ...names: string[]) {
  expect(await discoverPackages(names.map((name) => join(resolve('../..'), 'test-apps', name)))).toEqual([])
  for (const name of names) await admin.post('/api/install_app', { name })
}
export async function leaveApps() {
  document.querySelector('featherbase-bar')?.remove()
  platformCallsForThisPage(adminCalls)
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
}

function Layout({ per, label = 'Layout' }: { per?: string; label?: string }) {
  const [layout, setLayout, known] = useSavedChoice('layout', 'List', { valid: LAYOUTS, per })
  return (
    <div role="group" aria-label={label}>
      <output aria-busy={!known}>{layout}</output>
      {LAYOUTS.map((each) => <button key={each} onClick={() => setLayout(each)}>{each}</button>)}
      <button onClick={() => setLayout((now) => (now === 'List' ? 'Tiles' : 'List'))}>Switch</button>
      <button onClick={() => setLayout(null)}>Reset</button>
    </div>
  )
}

/** Leaves the page that is open and opens `app`'s, as `as`. `device`: another browser, which has seen nothing. */
export function openPage(app: string, as: TestClient, { device = false, page = <Layout /> }: { device?: boolean; page?: React.ReactNode } = {}) {
  cleanup()
  document.querySelector('featherbase-bar')?.remove()
  if (device) { localStorage.clear(); sessionStorage.clear() }
  localStorage.setItem('fc_token', as.token!)
  localStorage.setItem('fc_user', JSON.stringify({ row_id: as.user }))
  platformCallsForThisPage(pageCalls)
  forgetPlatformReads()
  const bar = document.createElement('featherbase-bar')
  bar.dataset.app = app
  document.body.prepend(bar)
  signPageCallsAs({ storedSignIn: true, app: `${app}@0.0.1` })
  return render(page)
}
export { Layout }

export const shown = (label = 'Layout') => screen.getByRole('group', { name: label }).querySelector('output')!
export const pick = (words: string, label = 'Layout') =>
  act(() => [...screen.getByRole('group', { name: label }).querySelectorAll('button')].find((button) => button.textContent === words)!.click())
/** The page has the server's answer. */
export const answered = () => screen.findByText((_text, element) => element?.tagName === 'OUTPUT' && element.getAttribute('aria-busy') === 'false')

/** Stands in the way of the calls for choices; `through` is what they do otherwise. */
export function interceptChoices(answer: (method: string, body: { value?: unknown }, through: () => Promise<Response>) => Promise<Response>) {
  const real = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => String(input).startsWith('/api/app_choices/')
    ? answer(init?.method ?? 'GET', init?.body ? JSON.parse(String(init.body)) as { value?: unknown } : {}, () => real(input, init))
    : real(input, init)) as typeof fetch
  return () => { globalThis.fetch = real }
}
/** A gate a call waits at until it is opened. */
export function gate() {
  let open = () => {}
  const opened = new Promise<void>((resolve) => { open = resolve })
  return { opened, open }
}
