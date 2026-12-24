// An app's own tests draw its pages to HTML with no browser (react-dom/server). What the kit gives a page is drawn there
// too: a link to the record beside the page, and a read or a remembered choice as it starts (#1800).
import { PlatformProvider, RecordLink, usePlatformRead, usePlatformReads, useSavedChoice } from '@featherbase/ui-kit'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'

const asked = () => Promise.reject(new Error('nothing is asked while drawing'))
const platform = { get: asked, post: asked, put: asked, patch: asked, delete: asked } as never

function Page() {
  const [layout, , known] = useSavedChoice('layout', 'table', { valid: ['table', 'board'] as const })
  const one = usePlatformRead<string>('/api/one')
  const [two] = usePlatformReads<string>(['/api/two'])
  return <p>{layout} {known ? 'known' : 'asking'} {one.loading ? 'loading' : 'read'} {two.data ?? 'nothing yet'}</p>
}

it('draws a page that reads and remembers, as it starts', () => {
  expect(renderToStaticMarkup(<PlatformProvider calls={platform}><Page /></PlatformProvider>)).toBe('<p>table asking loading nothing yet</p>')
})

it('draws a link to a record beside the page', () => {
  expect(renderToStaticMarkup(<RecordLink table="tasks.task" rowId="T-1" name="Paint the door" />)).toMatch(/<a [^>]*href="\?[^"]*T-1[^"]*"/)
})
