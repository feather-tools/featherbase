// #1991: ConfirmDialog, what a screen decides. That a real Tab key cannot leave it, and that it is drawn over pinned
// headings, frames and inside a shadow root, only a browser can show: e2e/leave-question.spec.ts and the part's
// stories (ConfirmDialog.stories.tsx) hold those.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { ConfirmDialog, Writes, isWriteControl } from '@featherbase/ui-kit'

const KIT = join(__dirname, '../../../packages/ui-kit')

function question(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onCancel = vi.fn()
  const onConfirm = vi.fn()
  const view = render(<ConfirmDialog open title="Delete 2 rows?" body="This cannot be undone." cancel="Cancel" confirm="Delete"
    onCancel={onCancel} onConfirm={onConfirm} testId="question" {...props} />)
  return { onCancel, onConfirm, ...view }
}

test('a screen reader is told it is a question to answer, with its title and its sentence', () => {
  question()
  const window = screen.getByRole('alertdialog', { name: 'Delete 2 rows?' })
  expect(window).toHaveAccessibleDescription('This cannot be undone.')
  expect(window).toBe(screen.getByTestId('question'))
})

test('the focus starts on the safe answer', async () => {
  question()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
})

test('Escape means the safe answer, wherever the focus is', () => {
  const { onCancel, onConfirm } = question()
  ;(document.activeElement as HTMLElement | null)?.blur()
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(onCancel).toHaveBeenCalledTimes(1)
  expect(onConfirm).not.toHaveBeenCalled()
})

test('a click outside the window means the safe answer; a click on its words does not', () => {
  const { onCancel } = question()
  fireEvent.click(screen.getByText('This cannot be undone.'))
  expect(onCancel).not.toHaveBeenCalled()
  fireEvent.click(screen.getByTestId('question').parentElement!)
  expect(onCancel).toHaveBeenCalledTimes(1)
})

test('each answer is told to the screen once, and the screen closes the window', () => {
  const { onCancel, onConfirm, rerender } = question()
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(onConfirm).toHaveBeenCalledTimes(1)
  expect(onCancel).not.toHaveBeenCalled()
  // Still open until the screen says otherwise: an answer that takes time keeps its window.
  expect(screen.getByTestId('question')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onCancel).toHaveBeenCalledTimes(1)
  rerender(<ConfirmDialog open={false} title="Delete 2 rows?" cancel="Cancel" confirm="Delete" onCancel={onCancel} onConfirm={onConfirm} testId="question" />)
  return waitFor(() => expect(screen.queryByTestId('question')).not.toBeInTheDocument())
})

test('while the answer is carried out both answers wait, and Escape and a click outside do nothing', () => {
  const { onCancel, onConfirm } = question({ busy: true, busyWords: 'Deleting…' })
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled()
  fireEvent.keyDown(document.body, { key: 'Escape' })
  fireEvent.click(screen.getByTestId('question').parentElement!)
  expect(onCancel).not.toHaveBeenCalled()
  expect(onConfirm).not.toHaveBeenCalled()
  expect(screen.getByTestId('question')).toBeInTheDocument()
})

test('a question asked from a write part is inside it, so View as stops its answers as it stops the button that asked', () => {
  const noop = () => {}
  render(
    <>
      <Writes><ConfirmDialog open title="Delete 2 rows?" cancel="Cancel" confirm="Delete" onCancel={noop} onConfirm={noop} /></Writes>
      <ConfirmDialog open title="Leave without saving?" cancel="Stay" confirm="Leave without saving" onCancel={noop} onConfirm={noop} />
    </>,
  )
  expect(isWriteControl(screen.getByRole('button', { name: 'Delete', hidden: true }))).toBe(true)
  expect(isWriteControl(screen.getByRole('button', { name: 'Leave without saving', hidden: true }))).toBe(false)
})

test('closed, it draws nothing a person can reach', () => {
  question({ open: false })
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})

test("shadcn's files stay private: the kit's public list names none of them, and no public part's props name a Base UI type", () => {
  const index = readFileSync(join(KIT, 'src/index.ts'), 'utf8')
  expect(index).not.toMatch(/['"]\.\/ui\//)
  expect(index).not.toMatch(/['"]\.\/lib\//)
  expect(readFileSync(join(KIT, 'src/ConfirmDialog.tsx'), 'utf8')).not.toContain('@base-ui')
  // Base UI is named only inside the private folder.
  const outside = readdirSync(join(KIT, 'src')).filter((file) => /\.tsx?$/.test(file) && readFileSync(join(KIT, 'src', file), 'utf8').includes('@base-ui/'))
  expect(outside).toEqual([])
})
