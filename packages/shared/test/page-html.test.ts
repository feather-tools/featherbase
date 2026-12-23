import { describe, expect, test } from 'vitest'
import { PAGE_GUIDE, PAGE_STARTER, PAGE_TAGS, checkPageHtml, conditionFilters, editPageHtml, meets, piecesOff, readValues } from '../src'

const facts = { me: 'asha', today: '2026-12-23' }
const mistakes = (html: string) => checkPageHtml(html).mistakes

describe('#1410 the tags of a page', () => {
  test('the page to start from has no mistake, and the guide names every tag', () => {
    expect(mistakes(PAGE_STARTER)).toEqual({})
    for (const tag of Object.keys(PAGE_TAGS)) expect(PAGE_GUIDE).toContain(`<${tag}`)
  })

  test('each mistake is named with its line, and every one at once', () => {
    const found = mistakes('<h2>Plan</h2>\n<fb-list table="Task" witout="bulk"></fb-list>\n<fb-lst></fb-lst>\n<fb-form></fb-form>')
    expect(Object.keys(found)).toEqual(['line 2', 'line 3', 'line 4'])
    expect(found['line 2']).toContain('witout')
  })

  test('what is not on the page is not checked: a comment, a script, the words of a style', () => {
    expect(mistakes('<!-- <fb-lst> --><script>const a = "<fb-lst>"</script><style>/* <fb-lst> */</style>')).toEqual({})
  })
})

describe('#1410 what a tag\'s settings mean', () => {
  test('without takes pieces off; only keeps just those named', () => {
    expect(piecesOff('bulk, views', null)).toEqual(['bulk', 'views'])
    expect(piecesOff(null, 'search')).not.toContain('search')
    expect(piecesOff(null, 'search')).toContain('pager')
    expect(piecesOff(null, null)).toEqual([])
  })

  test('a condition becomes the list\'s own filters, with me and today filled in', () => {
    expect(conditionFilters('status != Done and due_on < today and assigned_to = me', facts))
      .toEqual([['status', '!=', 'Done'], ['due_on', '<', '2026-12-23'], ['assigned_to', '=', 'asha']])
    expect(conditionFilters('status in (Open, Waiting)', facts)).toEqual([['status', 'in', ['Open', 'Waiting']]])
    expect(conditionFilters('title = "Salt and pepper"', facts)).toEqual([['title', '=', 'Salt and pepper']])
    expect(() => conditionFilters('status is Done', facts)).toThrow()
  })

  test('a button shows on the rows its condition holds for', () => {
    expect(meets({ status: 'Open' }, 'status != Done', facts)).toBe(true)
    expect(meets({ status: 'Done' }, 'status != Done', facts)).toBe(false)
    expect(meets({ planned_qty: null }, 'planned_qty is blank', facts)).toBe(true)
    expect(meets({ due_on: '2026-12-22' }, 'due_on < today', facts)).toBe(true)
    expect(meets({}, undefined, facts)).toBe(true)
  })

  test('the values a button saves', () => {
    expect(readValues('status = Done, done_on = today, done_by = me, note = blank', facts)).toEqual({ status: 'Done', done_on: '2026-12-23', done_by: 'asha', note: null })
  })
})

describe('#1410 editing a page', () => {
  test('each edit is found exactly once, or nothing is changed', () => {
    expect(editPageHtml('<p>One</p><p>Two</p>', [{ old_text: 'One', new_text: '1' }, { old_text: '1</p>', new_text: '$&</p>' }])).toBe('<p>$&</p><p>Two</p>')
    expect(() => editPageHtml('<p>One</p><p>One</p>', [{ old_text: 'One', new_text: '1' }])).toThrow()
    expect(() => editPageHtml('<p>One</p>', [{ old_text: 'Two', new_text: '2' }])).toThrow()
  })
})
