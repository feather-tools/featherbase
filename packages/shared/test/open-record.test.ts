import { describe, expect, it } from 'vitest'
import { openRecordIn, withOpenRecord, withoutOpenRecord } from '../src'

const page = '/tickets/?ticket=FT-00214&q=a%20b#view=mine'

describe('a record open in an app page\'s address (#1744)', () => {
  it('joins the address and leaves the rest of it word for word', () => {
    expect(withOpenRecord(page, { table: 'Store Asset', row: 'a/1' }))
      .toBe('/tickets/?ticket=FT-00214&q=a%20b&open_table=Store%20Asset&open_row=a%2F1#view=mine')
    expect(withOpenRecord('/tickets/', { table: 'Person', row: 'psn_1', full: true }))
      .toBe('/tickets/?open_table=Person&open_row=psn_1&open_full=1')
  })

  it('reads back as it was written, full page or beside', () => {
    expect(openRecordIn(withOpenRecord(page, { table: 'Store Asset', row: 'a/1' }))).toEqual({ table: 'Store Asset', row: 'a/1', full: false })
    expect(openRecordIn(withOpenRecord(page, { table: 'Person', row: 'psn_1', full: true }))).toEqual({ table: 'Person', row: 'psn_1', full: true })
  })

  it('takes the place of the record open before it', () => {
    const first = withOpenRecord(page, { table: 'Person', row: 'psn_1', full: true })
    expect(openRecordIn(withOpenRecord(first, { table: 'Person', row: 'psn_2' }))).toEqual({ table: 'Person', row: 'psn_2', full: false })
  })

  it('goes from the address, however its own pieces were encoded', () => {
    expect(withoutOpenRecord(withOpenRecord(page, { table: 'Person', row: 'psn_1', full: true }))).toBe(page)
    expect(withoutOpenRecord('/tickets/?open%5Ftable=Person&open_row=psn_1')).toBe('/tickets/')
  })

  it('no record is open without both its Table and its row', () => {
    expect(openRecordIn(page)).toBeNull()
    expect(openRecordIn('/tickets/?open_table=Person')).toBeNull()
    expect(openRecordIn('/tickets/?open_row=psn_1')).toBeNull()
  })
})
