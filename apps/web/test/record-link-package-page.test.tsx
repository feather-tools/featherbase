// #1703: on a package's page a record is a link only where this viewer can open it: on the package's own page for it,
// or in the Admin for someone who can use the Admin (the test the Starred list uses, #1688); otherwise it is plain
// text, never a link to "Your apps … ask your administrator". The viewer is asked once per page, never per link.
// These render the kit alone, as a package's page does. Every record is made up.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { RecordLink, RecordPagesProvider, forgetPlatformReads, thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { rowHref } from 'shared'

// a package's page, not the Admin
beforeEach(() => thisPageIsTheAdmin(false))

function serve({ admin }: { admin: boolean }) {
  const asked: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(String(url))
    // the page's own client names the app versions it speaks first, once per page
    if (String(url).includes('/api/runtime_app_versions')) return new Response('[]', { status: 200 })
    return new Response(JSON.stringify(String(url).includes('/api/whoami') ? { capabilities: { admin } } : {}), { status: 200 })
  }))
  return asked
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); forgetPlatformReads() })
const jobPage = (table: string, row: string) => (table === 'planner.job' ? `/planner/jobs/${row}` : undefined)

describe('a record on a package page', () => {
  test('that would open in the Admin is plain text for someone who cannot use the Admin', async () => {
    const asked = serve({ admin: false })
    render(<RecordLink table="Site" rowId="LKS" name="Lakeside" />)
    await vi.waitFor(() => expect(asked).toContain('/api/whoami'))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByText('Lakeside').closest('[data-record-link]')).toHaveAttribute('data-record-link', 'text')
  })

  test('opens in the Admin for someone who can use the Admin', async () => {
    serve({ admin: true })
    render(<RecordLink table="Site" rowId="LKS" name="Lakeside" />)
    expect(await screen.findByRole('link', { name: 'Lakeside' })).toHaveAttribute('href', rowHref('Site', 'LKS'))
  })

  test("opens on the package's own page for it, for anyone, without asking who they are", () => {
    const asked = serve({ admin: false })
    render(<RecordPagesProvider pageFor={jobPage}><RecordLink table="planner.job" rowId="JOB-1" name="Paint the hall" /></RecordPagesProvider>)
    expect(screen.getByRole('link', { name: 'Paint the hall' })).toHaveAttribute('href', '/planner/jobs/JOB-1')
    expect(asked).toEqual([])
  })

  test('the viewer is asked once for the whole page, however many records it shows', async () => {
    const asked = serve({ admin: true })
    render(<>{Array.from({ length: 30 }, (_, i) => <RecordLink key={i} table="Site" rowId={`S${i}`} name={`Store ${i}`} />)}</>)
    expect(await screen.findAllByRole('link')).toHaveLength(30)
    expect(asked.filter((url) => url.includes('/api/whoami'))).toHaveLength(1)
  })

  test('a record the caller says the viewer may not open asks nothing', () => {
    const asked = serve({ admin: true })
    render(<RecordLink table="Site" rowId="LKS" name="Lakeside" canOpen={false} />)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(asked).toEqual([])
  })

  test.each([true, false])('a record the page says has nowhere to open is plain text, whoever looks (uses the Admin: %s)', async (admin) => {
    const asked = serve({ admin })
    render(<RecordPagesProvider pageFor={() => null}>
      <RecordLink table="Site" rowId="LKS" name="Lakeside" /><RecordLink table="Site" rowId="RVB" name="Riverbend" inLink />
    </RecordPagesProvider>)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    for (const name of ['Lakeside', 'Riverbend'])
      expect(screen.getByText(name).closest('[data-record-link]')).toHaveAttribute('data-record-link', 'text')
    expect(asked).toEqual([])
  })
})
