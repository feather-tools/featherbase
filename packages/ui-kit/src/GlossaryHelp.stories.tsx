import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { GlossaryHelp } from './GlossaryHelp'
import { PlatformProvider, type PlatformCalls } from './platform'

/** A made-up platform whose glossary holds one word. */
const madeUp = (): PlatformCalls => ({
  get: async <T,>(path: string) => (path === '/api/glossary' ? { terms: [{
    id: 'T-1', canOpen: true, term: 'Coverage', app: 'shelves', appTitle: 'Shelves', definition: 'The aisles a person looks after.',
    examples: ['Asha has aisles 3 and 4.'], avoid: [{ word: 'scope', reason: 'reads as access rights' }],
    describes: [], picture: null, editedHere: false, appWordingChanged: false,
  }] } : { capabilities: { admin: true } }) as T,
  post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
  delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T,
  download: async () => { throw new Error('Nothing to download') },
})
function OnAPage({ word }: { word: string }) {
  const [calls] = useState(madeUp)
  return <PlatformProvider calls={calls}><p className="text-sm text-ink">{word}<GlossaryHelp word={word} className="ml-1" /></p></PlatformProvider>
}

/** GlossaryHelp: a "?" beside a word that opens its meaning from the glossary, on any app's page. */
const meta = {
  title: 'Shop floor/GlossaryHelp',
  component: OnAPage,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { word: 'Coverage' },
} satisfies Meta<typeof OnAPage>
export default meta
type Story = StoryObj<typeof meta>

export const Closed: Story = {}

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(await page.findByRole('button', { name: 'What is Coverage?' }))
    await expect(await page.findByRole('dialog', { name: 'Coverage' })).toHaveTextContent('The aisles a person looks after.')
  },
}

/** A word the glossary doesn't have: no "?". */
export const NoTerm: Story = { args: { word: 'Rota' } }
