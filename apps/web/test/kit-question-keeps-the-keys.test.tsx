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
