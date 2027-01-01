// #1991: while a question is open, the keys that move through the page behind it stand down. They looked for a window
// by role "dialog"; a question is an "alertdialog", so arrows and Escape reached the page (review of PR 1993).
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ConfirmDialog, useListKeys } from '@featherbase/ui-kit'
import { useWalkKeys, type Walk } from '../src/components/SidewaysMenu'
import type { AddressNavigation } from '../src/lib/navigation'

const Question = () => (
  <ConfirmDialog open title="Leave without saving?" body="Your changes will be lost." cancel="Stay" confirm="Leave"
    onCancel={() => {}} onConfirm={() => {}} />
)

test("the list's keys do not move the record behind an open question, nor close it on Escape", () => {
  const keys = vi.fn(() => true)
  function List({ asking }: { asking: boolean }) {
    useListKeys(keys)
    return asking ? <Question /> : null
  }
  const view = render(<List asking />)
  screen.getByRole('alertdialog', { name: 'Leave without saving?' })
  fireEvent.keyDown(document.body, { key: 'ArrowDown' })
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(keys).not.toHaveBeenCalled()

  view.rerender(<List asking={false} />)
  fireEvent.keyDown(document.body, { key: 'ArrowDown' })
  expect(keys).toHaveBeenCalledWith('ArrowDown')
})

test('↓ does not walk to the next row behind an open question, from the page or from inside the question', () => {
  const replace = vi.fn()
  const nav = { replace } as unknown as AddressNavigation
  const walk = { position: 1, total: 2, next: { kind: 'row' } } as unknown as Walk
  function Page({ asking }: { asking: boolean }) {
    useWalkKeys(walk, nav)
    return asking ? <Question /> : null
  }
  const view = render(<Page asking />)
  fireEvent.keyDown(document.body, { key: 'ArrowDown' })
  fireEvent.keyDown(screen.getByRole('button', { name: 'Stay' }), { key: 'ArrowDown' })
  expect(replace).not.toHaveBeenCalled()

  view.rerender(<Page asking={false} />)
  fireEvent.keyDown(document.body, { key: 'ArrowDown' })
  expect(replace).toHaveBeenCalledTimes(1)
})

// The platform's record pane is a shadow root (featherbase-record). A selector on the document does not see a question
// drawn in one, and a key pressed in one reaches the page with the host as its target (re-check of PR 1993).
function shadowRoom() {
  const host = document.createElement('featherbase-record')
  document.body.append(host)
  const room = document.createElement('div')
  host.attachShadow({ mode: 'open' }).append(room)
  return { host, room }
}

test('a question inside a shadow root keeps the keys from a list on the page outside it', () => {
  // The list leaves the key alone here, so the walk hears it too once the question is gone.
  const keys = vi.fn(() => false), replace = vi.fn()
  const walk = { position: 1, total: 2, next: { kind: 'row' } } as unknown as Walk
  function Page() {
    useListKeys(keys)
    useWalkKeys(walk, { replace } as unknown as AddressNavigation)
    return null
  }
  render(<Page />)
  const { host, room } = shadowRoom()
  const pane = render(<Question />, { container: room })
  const stay = room.querySelector('button')!
  for (const from of [document.body, stay]) {
    fireEvent.keyDown(from, { key: 'ArrowDown' })
    fireEvent.keyDown(from, { key: 'Escape' })
  }
  expect(keys).not.toHaveBeenCalled()
  expect(replace).not.toHaveBeenCalled()

  pane.unmount()
  fireEvent.keyDown(document.body, { key: 'ArrowDown' })
  expect(keys).toHaveBeenCalledWith('ArrowDown')
  expect(replace).toHaveBeenCalledTimes(1)
  host.remove()
})

test('↓ while typing in a field inside a shadow root does not move the list outside it', () => {
  const keys = vi.fn(() => true), replace = vi.fn()
  const walk = { position: 1, total: 2, next: { kind: 'row' } } as unknown as Walk
  function Page() {
    useListKeys(keys)
    useWalkKeys(walk, { replace } as unknown as AddressNavigation)
    return null
  }
  render(<Page />)
  const { host, room } = shadowRoom()
  const field = document.createElement('input')
  room.append(field)
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(keys).not.toHaveBeenCalled()
  expect(replace).not.toHaveBeenCalled()
  host.remove()
})
