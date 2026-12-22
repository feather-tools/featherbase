import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { PlatformProvider, PlatformRefusal, type PlatformCalls, type PlatformFile } from './platform'
import { RecordPdf } from './RecordPdf'

/** A made-up platform whose PDF comes, waits for ever, or is refused. Made once per story: the kit keeps one store
 *  per client. */
const platform = (download: () => Promise<PlatformFile>): PlatformCalls => ({
  get: async <T,>() => ({}) as T, post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
  delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T, download,
})
const ready = platform(async () => ({ blob: new Blob(['%PDF-1.7'], { type: 'application/pdf' }), name: 'TASK-7.pdf' }))
const making = platform(() => new Promise(() => {}))
const refused = platform(async () => { throw new PlatformRefusal("You don't have read permission on Task.", 403, 'PermissionError') })

/** RecordPdf: a record's PDF, in its Table's print format, from the Admin's print page or any package's page. */
const meta = {
  title: 'Shop floor/RecordPdf',
  component: RecordPdf,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { table: 'other.task', row: 'TASK-7' },
} satisfies Meta<typeof RecordPdf>
export default meta
type Story = StoryObj<typeof meta>

export const Ready: Story = { render: (args) => <PlatformProvider calls={ready}><RecordPdf {...args} /></PlatformProvider> }
export const WhileItIsMade: Story = {
  render: (args) => <PlatformProvider calls={making}><RecordPdf {...args} /></PlatformProvider>,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Download PDF' }))
    await expect(within(canvasElement).getByRole('button', { name: 'Making the PDF…' })).toBeDisabled()
  },
}
export const Refused: Story = {
  render: (args) => <PlatformProvider calls={refused}><RecordPdf {...args} /></PlatformProvider>,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Download PDF' }))
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent("The PDF could not be made: You don't have read permission on Task.")
  },
}
