import { describe, expect, test } from 'vitest'
import { PAGE_GUIDE, PAGE_STARTER, PAGE_TAGS, checkPageHtml, conditionFilters, editPageHtml, meets, pageHref, piecesOff, readValues } from '../src'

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

  test('a button or a column outside a list, and a piece or sort a list does not have', () => {
    const found = mistakes([
      '<fb-action label="Done" set="status = Done"></fb-action>',
      '<fb-list table="Task" without="bulk, footer" sort="due_on sideways"></fb-list>',
      '<fb-list table="Task" where="status is Done"></fb-list>',
      '<fb-form table="Task" set="status"></fb-form>',
    ].join('\n'))
    expect(found['line 1']).toContain('goes inside an <fb-list>')
    expect(found['line 2']).toMatch(/no piece "footer".*"due_on sideways" is not a sort/)
    expect(found['line 3']).toContain('"status is Done" is not a condition')
    expect(found['line 4']).toContain('"status" is not a value to save')
  })

  test('every column a page names is given with its Table and line, for the server to check', () => {
    const { mistakes: wrong, tables, columns } = checkPageHtml([
      `<fb-list table='Task' columns="title, due_on" sort="due_on desc" where="status != Done" data-kind=plain hidden>`,
      '  <fb-action label="Done" when="assigned_to = me" set="done_on = today"/></fb-action>',
      '</fb-list></fb-list>',
      '<fb-form table="Store" row="S1" columns="name" without="code"></fb-form>',
    ].join('\n'))
    expect(wrong).toEqual({})
    expect(tables).toEqual([{ table: 'Task', at: 'line 1' }, { table: 'Store', at: 'line 4' }])
    expect(columns.map(({ table, column, at }) => `${at} ${table}.${column}`)).toEqual([
      'line 1 Task.title', 'line 1 Task.due_on', 'line 1 Task.due_on', 'line 1 Task.status',
      'line 2 Task.assigned_to', 'line 2 Task.done_on', 'line 4 Store.name', 'line 4 Store.code',
    ])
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

  test.each([
    ['status is not blank', { status: 'Open' }, true],
    ['status is not blank', { status: '' }, false],
    ['status in (Open, Waiting)', { status: 'Waiting' }, true],
    ['status not in (Open, Waiting)', { status: 'Waiting' }, false],
    ['title like %salt%', { title: 'Sea Salt' }, true],
    ['title not like %salt%', { title: 'Sea Salt' }, false],
    ['qty = 5', { qty: '5.0' }, true],
    ['qty > 5', { qty: 10 }, true],
    ['qty >= 5', { qty: 5 }, true],
    ['qty <= 5', { qty: 6 }, false],
    ['qty > 5', { qty: null }, false],
    ['seen = today', { seen: '2026-12-23T09:00:00Z' }, true],
    ['seen > today', { seen: '2026-12-24T09:00:00Z' }, true],
    ['active = true', { active: true }, true],
    ['parts = "[1]"', { parts: [1] }, true],
  ])('"%s" for %j: %s', (when, row, holds) => expect(meets(row, when, facts)).toBe(holds))

  test('the values a button saves', () => {
    expect(readValues('status = Done, done_on = today, done_by = me, note = blank', facts)).toEqual({ status: 'Done', done_on: '2026-12-23', done_by: 'asha', note: null })
  })
})

describe('#1410 a page\'s address', () => {
  test('is its name under the Admin', () => expect(pageHref('store-plan')).toBe('/featherbase/admin/page/store-plan'))
})

describe('#1410 editing a page', () => {
  test('each edit is found exactly once, or nothing is changed', () => {
    expect(editPageHtml('<p>One</p><p>Two</p>', [{ old_text: 'One', new_text: '1' }, { old_text: '1</p>', new_text: '$&</p>' }])).toBe('<p>$&</p><p>Two</p>')
    expect(() => editPageHtml('<p>One</p><p>One</p>', [{ old_text: 'One', new_text: '1' }])).toThrow()
    expect(() => editPageHtml('<p>One</p>', [{ old_text: 'Two', new_text: '2' }])).toThrow()
    expect(() => editPageHtml('<p>One</p>', [{ old_text: '', new_text: '2' }])).toThrow('Edit 1: the text to replace is not in the page')
  })
})
