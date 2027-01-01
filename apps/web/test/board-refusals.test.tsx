// Board, Calendar and Timeline when a drag cannot be saved, and when the press
// lands on a card's title link rather than the card. Gaps the merged web
// coverage report (ADR 0012) showed. The refusal is real: the row was deleted
// by someone else between the page loading and the drop. Pointer landing
// places are stubbed as in board-views.test.tsx (jsdom has no layout).
import { tableSlug } from 'shared'
import { afterEach } from 'vitest'
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { test, expect, renderApp } from './pg-test'

configure({ asyncUtilTimeout: 10_000 })

type Admin = Parameters<typeof renderApp>[1]
const enc = encodeURIComponent
const BOARD = 'Brf Deals'
const SCHED = 'Brf Schedule'

const pointer = (el: Element, type: string, clientX = 0) =>
  fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 0 }))

afterEach(() => {
  // @ts-expect-error jsdom has no elementFromPoint; the tests that need one install it
  delete document.elementFromPoint
})
function landOn(testid: string) {
  document.elementFromPoint = () => screen.getByTestId(testid)
}

async function seedBoard(admin: Admin) {
  await admin.post('/api/table_def', {
    name: BOARD,
    id_pattern: 'prompt',
    title_column: 'title',
    columns: [
      { column_name: 'title', column_type: 'Data', in_list_view: true },
      { column_name: 'stage', column_type: 'Choice', choices: 'Open\nWon' },
    ],
  })
  await admin.post('/api/save_row', { table: BOARD, row: { row_id: 'd1', title: 'Deal One', stage: 'Open' } })
}

async function seedSchedule(admin: Admin, row: Record<string, unknown>) {
  await admin.post('/api/table_def', {
    name: SCHED,
    id_pattern: 'prompt',
    title_column: 'title',
    columns: [
      { column_name: 'title', column_type: 'Data', in_list_view: true },
      { column_name: 'start_date', column_type: 'Date' },
      { column_name: 'end_date', column_type: 'Date' },
    ],
  })
  await admin.post('/api/save_row', { table: SCHED, row })
}

const pad = (n: number) => String(n).padStart(2, '0')
const thisMonth = (day: number) => {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(day)}`
}

test('Board: a card dropped after someone else deleted its row says why it did not move', async ({ admin }) => {
  await seedBoard(admin)
  await renderApp(`/featherbase/admin/table/${tableSlug(BOARD)}/view/kanban`, admin)
  await waitFor(() => expect(screen.getAllByTestId('kanban-card')).toHaveLength(1))
  await admin.delete(`/api/table/${enc(BOARD)}/d1?as_if_never=1`)
  fireEvent.pointerDown(document.querySelector('[data-card="d1"]') as HTMLElement)
  landOn('kanban-column-Won')
  fireEvent.pointerUp(screen.getByTestId('kanban-view'))
  expect(await screen.findByTestId('kanban-error')).toHaveTextContent(/not found/i)
})

test('Board: a card dragged by its name moves, and only by the main button', async ({ admin }) => {
  await seedBoard(admin)
  await renderApp(`/featherbase/admin/table/${tableSlug(BOARD)}/view/kanban`, admin)
  await waitFor(() => expect(screen.getAllByTestId('kanban-card')).toHaveLength(1))
  const name = () => within(screen.getByTestId('kanban-card')).getByRole('link', { name: 'Deal One' })
  landOn('kanban-column-Won')
  // The other button opens the link's menu.
  fireEvent.pointerDown(name(), { button: 2 })
  fireEvent.pointerUp(screen.getByTestId('kanban-view'))
  await new Promise((r) => setTimeout(r, 200))
  expect(within(screen.getByTestId('kanban-column-Open')).getByText('Deal One')).toBeInTheDocument()
  // The browser's own drag of a link would take the pointer away.
  expect(fireEvent.dragStart(name())).toBe(false)
  fireEvent.pointerDown(name())
  fireEvent.pointerUp(screen.getByTestId('kanban-view'))
  await waitFor(() => expect(within(screen.getByTestId('kanban-column-Won')).getByText('Deal One')).toBeInTheDocument())
})

test('Calendar: an event dropped after someone else deleted its row says why it did not move', async ({ admin }) => {
  await seedSchedule(admin, { row_id: 's1', title: 'Kickoff', start_date: thisMonth(3) })
  await renderApp(`/featherbase/admin/table/${tableSlug(SCHED)}/view/calendar`, admin)
  await waitFor(() => expect(within(screen.getByTestId(`cal-cell-${thisMonth(3)}`)).getByText('Kickoff')).toBeInTheDocument())
  await admin.delete(`/api/table/${enc(SCHED)}/s1?as_if_never=1`)
  fireEvent.pointerDown(document.querySelector('[data-event="s1"]') as HTMLElement)
  landOn(`cal-cell-${thisMonth(5)}`)
  fireEvent.pointerUp(screen.getByTestId('calendar-view'))
  expect(await screen.findByTestId('calendar-error')).toHaveTextContent(/not found/i)
})

test('Calendar: an event dragged by its name moves', async ({ admin }) => {
  await seedSchedule(admin, { row_id: 's1', title: 'Kickoff', start_date: thisMonth(3) })
  await renderApp(`/featherbase/admin/table/${tableSlug(SCHED)}/view/calendar`, admin)
  const from = await screen.findByTestId(`cal-cell-${thisMonth(3)}`)
  const name = await within(from).findByRole('link', { name: 'Kickoff' })
  expect(fireEvent.dragStart(name)).toBe(false)
  fireEvent.pointerDown(name)
  landOn(`cal-cell-${thisMonth(5)}`)
  fireEvent.pointerUp(screen.getByTestId('calendar-view'))
  await waitFor(() => expect(within(screen.getByTestId(`cal-cell-${thisMonth(5)}`)).getByText('Kickoff')).toBeInTheDocument())
  expect(String(((await admin.get(`/api/table/${enc(SCHED)}/s1`)) as { start_date: string }).start_date).slice(0, 10)).toBe(thisMonth(5))
})

/** The board and the calendar, each with one thing to drag, where it may be dropped, and its name. */
const DRAGS = {
  Board: async (admin: Admin) => {
    await seedBoard(admin)
    await renderApp(`/featherbase/admin/table/${tableSlug(BOARD)}/view/kanban`, admin)
    return { name: await screen.findByRole('link', { name: 'Deal One' }), thing: 'kanban-card', target: 'kanban-column-Won' }
  },
  Calendar: async (admin: Admin) => {
    await seedSchedule(admin, { row_id: 's1', title: 'Kickoff', start_date: thisMonth(3) })
    await renderApp(`/featherbase/admin/table/${tableSlug(SCHED)}/view/calendar`, admin)
    return { name: await screen.findByRole('link', { name: 'Kickoff' }), thing: 'cal-event', target: `cal-cell-${thisMonth(5)}` }
  },
}
const carried = (thing: string) => screen.getByTestId(thing).className.includes('opacity-50')
/** Long enough for a save to have shown. */
const settled = () => new Promise((r) => setTimeout(r, 300))

for (const [view, seed] of Object.entries(DRAGS)) {
  test(`${view}: letting go outside it, or a pointer taken away, ends the drag`, async ({ admin }) => {
    const { name, thing, target } = await seed(admin)
    for (const end of ['pointerUp', 'pointerCancel'] as const) {
      fireEvent.pointerDown(name)
      expect(carried(thing)).toBe(true)
      document.elementFromPoint = () => document.body
      fireEvent[end](document.body)
      expect(carried(thing), end).toBe(false)
      // A later click in the view is a click.
      landOn(target)
      fireEvent.pointerUp(screen.getByTestId(target))
      await settled()
      expect(within(screen.getByTestId(target)).queryByTestId(thing), end).toBeNull()
    }
  })

  test(`${view}: Escape cancels the drag, and letting go then neither moves nor opens`, async ({ admin }) => {
    const { name, thing, target } = await seed(admin)
    fireEvent.pointerDown(name)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(carried(thing)).toBe(false)
    landOn(target)
    fireEvent.pointerUp(name)
    fireEvent.click(name)
    await settled()
    expect(within(screen.getByTestId(target)).queryByTestId(thing)).toBeNull()
    expect(name).toBeInTheDocument()
    // The next click opens it.
    fireEvent.pointerDown(name)
    landOn(thing)
    fireEvent.pointerUp(name)
    fireEvent.click(name)
    await waitFor(() => expect(screen.queryByTestId(target)).toBeNull())
  })
}

test('Timeline: a bar resized after someone else deleted its row says why it did not change', async ({ admin }) => {
  await seedSchedule(admin, { row_id: 't1', title: 'Design', start_date: '2026-03-02', end_date: '2026-03-05' })
  await renderApp(`/featherbase/admin/table/${tableSlug(SCHED)}/view/gantt`, admin)
  const handle = await screen.findByTestId('gantt-resize-t1')
  await admin.delete(`/api/table/${enc(SCHED)}/t1?as_if_never=1`)
  pointer(handle, 'pointerdown', 100)
  pointer(screen.getByTestId('gantt-view'), 'pointermove', 100 + 3 * 40)
  pointer(screen.getByTestId('gantt-view'), 'pointerup')
  expect(await screen.findByTestId('gantt-error')).toHaveTextContent(/not found/i)
})

test('Timeline: a bar resized with the pointer let go outside the view is saved, and a pointer taken away ends it unsaved', async ({ admin }) => {
  await seedSchedule(admin, { row_id: 't1', title: 'Design', start_date: '2026-03-02', end_date: '2026-03-05' })
  await renderApp(`/featherbase/admin/table/${tableSlug(SCHED)}/view/gantt`, admin)
  const handle = await screen.findByTestId('gantt-resize-t1')
  const end = () => screen.getByTestId('gantt-bar-t1').dataset.end
  pointer(handle, 'pointerdown', 100)
  pointer(document.body, 'pointermove', 100 + 2 * 40)
  await waitFor(() => expect(end()).toBe('2026-03-07'))
  pointer(document.body, 'pointercancel')
  await waitFor(() => expect(end()).toBe('2026-03-05'))
  pointer(handle, 'pointerdown', 100)
  pointer(document.body, 'pointermove', 100 + 3 * 40)
  pointer(document.body, 'pointerup', 100 + 3 * 40)
  await waitFor(async () => expect(String(((await admin.get(`/api/table/${enc(SCHED)}/t1`)) as { end_date: string }).end_date).slice(0, 10)).toBe('2026-03-08'))
  await waitFor(() => expect(end()).toBe('2026-03-08'))
  // Let go is let go: the bar follows the pointer no more.
  pointer(screen.getByTestId('gantt-view'), 'pointermove', 100 + 6 * 40)
  await new Promise((r) => setTimeout(r, 200))
  expect(end()).toBe('2026-03-08')
})
