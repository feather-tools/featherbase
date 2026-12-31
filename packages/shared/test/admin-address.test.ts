// #1954: the Admin's address of a record, and the words in it that mean the Admin on purpose.
import { describe, expect, test } from 'vitest'
import { adminRecordAt, inAdmin, meansAdmin, rowHref, withoutMeansAdmin } from '../src/index'

const ADDRESS = rowHref('tickets.ticket', 'FT 1/2')

describe('adminRecordAt', () => {
  test('reads the record, its query and its hash', () => {
    const at = adminRecordAt(`${ADDRESS}?path=%7B%7D#comment-C-1`)!
    expect([at.slug, at.row, at.query.get('path'), at.hash]).toEqual(['tickets.ticket', 'FT 1/2', '{}', '#comment-C-1'])
  })
  test('spells the Table as addresses do', () => expect(adminRecordAt('/featherbase/admin/table/Sales%20Order/row/1')!.slug).toBe('sales-order'))
  test.each(['/featherbase/admin/table/person', '/featherbase/admin/table/person/new', '/tickets/?ticket=1', '/featherbase/admin/table/person/row/%E0%A4%A', ''])('%s is no record of the Admin', (address) => {
    expect(adminRecordAt(address)).toBeNull()
  })
})

describe('the Admin on purpose', () => {
  test.each(['', '?path=x', '#comment-1', '?path=x#comment-1'])('is said once, and taken out again, in an address ending "%s"', (rest) => {
    const said = inAdmin(ADDRESS + rest)
    expect(meansAdmin(said)).toBe(true)
    expect(inAdmin(said)).toBe(said)
    expect(withoutMeansAdmin(said)).toBe(ADDRESS + rest)
    expect(meansAdmin(ADDRESS + rest)).toBe(false)
  })
  test('is taken out from between others', () => expect(withoutMeansAdmin(`${ADDRESS}?in_admin=1&path=x`)).toBe(`${ADDRESS}?path=x`))
  test('is not said of any other address', () => expect(inAdmin('/featherbase/admin/table/person')).toBe('/featherbase/admin/table/person'))
})
