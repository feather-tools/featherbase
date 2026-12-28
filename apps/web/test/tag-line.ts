// A record's tag line, as a person uses it (packages/ui-kit/src/Tags.tsx).
import { waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const SLOW = { timeout: 15_000 }

/** Presses "+ Tag" unless its list is open already, and answers its search box. */
export async function openTags(panel: HTMLElement): Promise<HTMLElement> {
  if (!within(panel).queryByTestId('tag-input')) await userEvent.click(await within(panel).findByTestId('tag-add', {}, SLOW))
  return within(panel).findByTestId('tag-input')
}
export async function addTag(panel: HTMLElement, word: string): Promise<void> {
  await userEvent.type(await openTags(panel), `${word}{Enter}`)
}
export const chipsOn = (panel: HTMLElement) => within(panel).queryAllByTestId('tag-chip').map((chip) => chip.firstChild?.textContent)
export const showsTags = (panel: HTMLElement, ...tags: string[]) => waitFor(() => { if (chipsOn(panel).join() !== tags.join()) throw new Error(`Tags shown: ${chipsOn(panel).join() || 'none'}`) }, SLOW)
