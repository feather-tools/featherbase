// #1744: on an app's page a record opens on the app's own page for it, else inside the app: at the address of the page
// the person is on, with the record open in it. Only whether they may read it decides; who can use the Admin is never
// asked. These render the kit alone, as an app's page does. Every record is made up.
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { RecordLink, RecordPagesProvider, forgetPlatformReads, pageOffered, thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { ADDRESS_CHANGE_EVENT, openRecordIn, rowHref, withOpenRecord, withoutOpenRecord } from 'shared'

const asked: string[] = []
beforeEach(() => {
  thisPageIsTheAdmin(false) // an app's page, not the Admin
  window.history.replaceState(null, '', '/planner/?job=JOB-1#view=mine')
  asked.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => { asked.push(String(url)); return new Response('{}', { status: 200 }) }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); forgetPlatformReads(); window.history.replaceState(null, '', '/') })
const jobPage = (table: string, row: string) => (table === 'planner.job' ? `/planner/jobs/${row}` : undefined)
const HERE = '/planner/?job=JOB-1&open_table=Site&open_row=LKS#view=mine'

describe("a record on an app's page", () => {
  test('opens at the page the person is on, whoever they are, and asks nothing', () => {
    render(<RecordLink table="Site" rowId="LKS" name="Lakeside" />)
    expect(screen.getByRole('link', { name: 'Lakeside' })).toHaveAttribute('href', HERE)
    expect(asked).toEqual([])
  })

  test('takes the place of a record already open there', () => {
    window.history.replaceState(null, '', withOpenRecord('/planner/?job=JOB-1#view=mine', { table: 'Person', row: 'psn_1', full: true }))
    render(<RecordLink table="Site" rowId="LKS" name="Lakeside" />)
    expect(screen.getByRole('link', { name: 'Lakeside' })).toHaveAttribute('href', HERE)
  })

  test('follows the page as its address changes', () => {
    render(<RecordLink table="Site" rowId="LKS" name="Lakeside" />)
    act(() => { window.history.replaceState(null, '', '/planner/?job=JOB-2'); window.dispatchEvent(new Event(ADDRESS_CHANGE_EVENT)) })
    expect(screen.getByRole('link', { name: 'Lakeside' })).toHaveAttribute('href', '/planner/?job=JOB-2&open_table=Site&open_row=LKS')
  })

  test("opens on the app's own page for it, and that page is offered to the platform's bar while it is shown", () => {
    const { unmount } = render(<RecordPagesProvider pageFor={jobPage}><RecordLink table="planner.job" rowId="JOB-1" name="Paint the hall" /></RecordPagesProvider>)
    expect(screen.getByRole('link', { name: 'Paint the hall' })).toHaveAttribute('href', '/planner/jobs/JOB-1')
    expect(pageOffered('planner.job', 'JOB-9')).toBe('/planner/jobs/JOB-9')
    expect(pageOffered('Site', 'LKS')).toBeUndefined()
    unmount()
    expect(pageOffered('planner.job', 'JOB-9')).toBeUndefined()
  })

  test('that the viewer may not read is plain text', () => {
    render(<RecordLink table="Site" rowId="LKS" name="Lakeside" canOpen={false} />)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(asked).toEqual([])
  })

  test('the page says has nowhere to open is plain text', () => {
    render(<RecordPagesProvider pageFor={() => null}>
      <RecordLink table="Site" rowId="LKS" name="Lakeside" /><RecordLink table="Site" rowId="RVB" name="Riverbend" inLink />
    </RecordPagesProvider>)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    for (const name of ['Lakeside', 'Riverbend'])
      expect(screen.getByText(name).closest('[data-record-link]')).toHaveAttribute('data-record-link', 'text')
  })
})

test('in the Admin a record opens on its own page there, as before', () => {
  thisPageIsTheAdmin()
  render(<RecordLink table="Site" rowId="LKS" name="Lakeside" />)
  expect(screen.getByRole('link', { name: 'Lakeside' })).toHaveAttribute('href', rowHref('Site', 'LKS'))
})

test("an address keeps the app's own words around the record open in it", () => {
  const page = '/planner/?q=a%20b+c&flag#view=mine&type=x'
  const open = withOpenRecord(page, { table: 'Store & Co', row: 'a/b#1' })
  expect(openRecordIn(open)).toEqual({ table: 'Store & Co', row: 'a/b#1', full: false })
  expect(withoutOpenRecord(open)).toBe(page)
  expect(openRecordIn(page)).toBeNull()
  expect(openRecordIn('/planner/?open_table=Site')).toBeNull()
})
