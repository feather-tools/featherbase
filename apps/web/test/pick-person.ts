import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/** Finds a person in the assign box by part of their name or email address, and assigns the row to them. */
export async function assignTo(panel: HTMLElement, text: string) {
  await userEvent.type(await within(panel).findByTestId('assign-to', {}, { timeout: 15_000 }), text)
  await userEvent.click(await screen.findByTestId('link-option', {}, { timeout: 15_000 }))
  await userEvent.click(within(panel).getByTestId('assign-submit'))
}
