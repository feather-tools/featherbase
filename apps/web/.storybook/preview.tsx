import type { Preview } from '@storybook/react-vite'
import { mswLoader } from 'msw-storybook-addon/csf3'
import { configure } from 'storybook/test'
import { thisPageIsTheAdmin } from '@featherbase/ui-kit'
import '../src/index.css'

// #1703: stories are drawn as in the Admin, where every record link opens.
thisPageIsTheAdmin()

// A busy machine takes longer than the usual one second to load a part a story opens late (the spreadsheet reader).
// A story that passes waits no longer for this; one that fails says why before the run's own 15 seconds are up.
configure({ asyncUtilTimeout: 5_000 })

// Stories answer /api from recordings (stories/replay.ts), given as each
// story's `parameters.msw`; nothing reaches a server.
const preview: Preview = {
  loaders: [mswLoader()],
  // Desktop first: every story opens at the width people use (layout tests too).
  initialGlobals: { viewport: { value: 'desktop', isRotated: false } },
  parameters: {
    viewport: { options: { desktop: { name: 'Desktop 1280', styles: { width: '1280px', height: '800px' }, type: 'desktop' } } },
    layout: 'fullscreen',
    a11y: { test: 'todo' },
  },
}
export default preview
