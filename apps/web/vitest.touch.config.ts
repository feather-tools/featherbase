// The stories tagged `touch`, in a browser whose pointer is a finger: part of `pnpm --filter web test:stories`.
import { storyTests } from './vitest.storybook.config'

export default storyTests({ touch: true })
