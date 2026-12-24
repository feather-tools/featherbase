// An app's own tests draw its pages to HTML with no browser (react-dom/server). What the kit gives a page is drawn there
// too: a link to the record beside the page, and a read or a remembered choice as it starts (#1800). There is no server to
// remember a choice, so its start is all there is to know.
import { PlatformProvider, RecordLink, thisPageIsTheAdmin, usePlatformRead, useSavedChoice } from '@featherbase/ui-kit'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'

const asked = () => Promise.reject(new Error('nothing is asked while drawing'))
const platform = { get: asked, post: asked, put: asked, patch: asked, delete: asked } as never

function Page() {
  const [layout, , known] = useSavedChoice('layout', 'table', { valid: ['table', 'board'] as const })
  const read = usePlatformRead<string>('/api/one')
  return <p>{layout} {known ? 'known' : 'asking'} {read.loading ? 'loading' : 'read'}</p>
}

it('draws a page that reads and remembers, as it starts', () => {
  expect(renderToStaticMarkup(<PlatformProvider calls={platform}><Page /></PlatformProvider>)).toBe('<p>table known loading</p>')
})

it('draws a link to a record beside the page', () => {
  thisPageIsTheAdmin(false) // an app's page, not the Admin
  expect(renderToStaticMarkup(<RecordLink table="tasks.task" rowId="T-1" name="Paint the door" />)).toMatch(/<a [^>]*href="\?[^"]*T-1[^"]*"/)
})
