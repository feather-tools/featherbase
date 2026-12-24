import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

type Inside = Pick<typeof screen, 'findByRole'>

/** The box a new comment is written in, opened from its one line where nobody is writing yet (#1827). */
export async function commentBox(inside: Inside = screen, wait: { timeout?: number } = {}): Promise<HTMLTextAreaElement> {
  const write = within(await inside.findByRole('region', { name: 'Write' }, wait))
  const line = write.queryByRole('button', { name: 'Write a comment' })
  if (line) await userEvent.click(line)
  return write.getByTestId<HTMLTextAreaElement>('comment-input')
}

/** Whether nothing is being written: the box is its one line. */
export const nothingWritten = () => within(screen.getByRole('region', { name: 'Write' })).queryByRole('button', { name: 'Write a comment' }) !== null
