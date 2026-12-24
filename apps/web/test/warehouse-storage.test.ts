// What the warehouse browser keeps in the browser (#969): a copy draft. Anything
// that is not the JSON it wrote reads as nothing kept, rather than breaking the page.
import { afterEach, describe, expect, test } from 'vitest'
import { readCopyDraft } from '../src/lib/warehouse'

afterEach(() => {
  sessionStorage.clear()
})

describe('kept warehouse state that is not readable', () => {
  test('a copy draft that is not JSON reads as no draft', () => {
    sessionStorage.setItem('fb-warehouse-copy::sales/main/stores', '{not json')
    expect(readCopyDraft('sales/main/stores')).toBeUndefined()
  })
})
