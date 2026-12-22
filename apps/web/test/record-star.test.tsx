// A person's star on a record, the UI kit's component on its own (#1683), with a stand-in for the page's calls.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { PlatformProvider, PlatformRefusal, RecordStar, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(() => { cleanup() })

function renderStar(put: () => Promise<unknown> = async () => ({})) {
  const get = vi.fn(async () => ({ stars: [{ table: 'Task', row_id: 'T/2' }] }))
  const [putting, deleting] = [vi.fn(put), vi.fn(async () => ({}))]
  const none = async <T,>() => ({}) as T
  const calls = { get, put: putting, delete: deleting, post: none, patch: none, upload: none } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><RecordStar table="Task" row="T-1" name="Buy milk" /><RecordStar table="Task" row="T/2" name="Book the van" /></PlatformProvider>)
  return { get, putting, deleting }
}
const star = async (name: string) => { const s = await screen.findByRole('button', { name: `Star: ${name}` }); await waitFor(() => expect(s).toBeEnabled()); return s }

test('one read serves every star, and each says whether its record is starred', async () => {
  const { get } = renderStar()
  expect(await star('Buy milk')).toHaveAttribute('aria-pressed', 'false')
  expect(await star('Book the van')).toHaveAttribute('aria-pressed', 'true')
  expect(get).toHaveBeenCalledTimes(1)
})

test('a press shows at once, and one made while it saves is saved after it', async () => {
  let done!: () => void
  const { putting, deleting } = renderStar(() => new Promise<unknown>((resolve) => { done = () => resolve({}) }))
  const milk = await star('Buy milk')
  await userEvent.click(milk)
  expect(milk).toHaveAttribute('aria-pressed', 'true')
  expect(putting).toHaveBeenCalledWith('/api/stars', { table: 'Task', row_id: 'T-1' })
  await userEvent.click(milk)
  expect(milk).toHaveAttribute('aria-pressed', 'false')
  expect(deleting).not.toHaveBeenCalled()
  done()
  await waitFor(() => expect(deleting).toHaveBeenCalledWith('/api/stars/Task/T-1'))
  expect(putting).toHaveBeenCalledTimes(1)
})

test('taking a star off names the record in the address, whatever its id holds', async () => {
  const { deleting } = renderStar()
  await userEvent.click(await star('Book the van'))
  expect(deleting).toHaveBeenCalledWith('/api/stars/Task/T%2F2')
})

test("a refusal takes the star back and says why, in the platform's words", async () => {
  renderStar(async () => { throw new PlatformRefusal('No such record', 404, 'NotFoundError') })
  const milk = await star('Buy milk')
  await userEvent.click(milk)
  expect(await screen.findByRole('alert')).toHaveTextContent('No such record')
  expect(milk).toHaveAttribute('aria-pressed', 'false')
  expect(milk.closest('[data-writes]')).not.toBeNull()
})

test("the refusal goes once the person leaves the star", async () => {
  renderStar(async () => { throw new PlatformRefusal('No such record', 404, 'NotFoundError') })
  await userEvent.click(await star('Buy milk'))
  await screen.findByRole('alert')
  await userEvent.tab()
  expect(screen.queryByRole('alert')).toBeNull()
})
