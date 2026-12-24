// An app's own tests read its files and draw its pages to HTML with no browser (react-dom/server). What the kit gives a
// page is drawn there too: a link to the record beside the page, and a read or a remembered choice as it starts (#1800).
// There is no server to remember a choice, so its start is all there is to know. This suite runs in a stand-in browser,
// so it is taken away before the kit is loaded.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let kit: typeof import('@featherbase/ui-kit'), sdk: typeof import('@featherbase/sdk'), draw: typeof import('react-dom/server').renderToStaticMarkup
beforeEach(async () => {
  for (const name of ['window', 'document', 'location', 'localStorage', 'sessionStorage']) vi.stubGlobal(name, undefined)
  vi.resetModules()
  kit = await import('@featherbase/ui-kit'); sdk = await import('@featherbase/sdk'); draw = (await import('react-dom/server')).renderToStaticMarkup
})
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

const asked = () => Promise.reject(new Error('nothing is asked while drawing'))
const platform = { get: asked, post: asked, put: asked, patch: asked, delete: asked } as never

it("makes an app's client, as a file of the app does when a test only reads it", () => {
  expect(sdk.appClient('tasks', '1.0.0').headers).toEqual({ 'X-Featherbase-App-Version': 'tasks@1.0.0' })
})

it('draws a page that reads and remembers, as it starts', () => {
  const { PlatformProvider, usePlatformRead, useSavedChoice } = kit
  function Page() {
    const [layout, , known] = useSavedChoice('layout', 'table', { valid: ['table', 'board'] as const })
    const read = usePlatformRead<string>('/api/one')
    return <p>{layout} {known ? 'known' : 'asking'} {read.loading ? 'loading' : 'read'}</p>
  }
  expect(draw(<PlatformProvider calls={platform}><Page /></PlatformProvider>)).toBe('<p>table known loading</p>')
})

it('draws a link to a record beside the page', () => {
  kit.thisPageIsTheAdmin(false) // an app's page, not the Admin
  expect(draw(<kit.RecordLink table="tasks.task" rowId="T-1" name="Paint the door" />)).toMatch(/<a [^>]*href="\?[^"]*T-1[^"]*"/)
})
