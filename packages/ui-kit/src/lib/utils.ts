// shadcn's class joiner (https://ui.shadcn.com/docs/installation/manual), taught the kit's own sizes (theme.css).
// Untaught, it takes `text-control` for a colour and drops it beside `text-ink`. For shadcn's files in ../ui only:
// the kit's own parts keep `cx` and `recipe` (../cx.ts), which also hold the touch sizes.
import { createCn } from 'cn/config'

export const cn = createCn({
  extend: {
    theme: {
      text: ['control'],
      radius: ['card', 'control'],
      spacing: ['control', 'control-x', 'touch'],
      shadow: ['panel', 'raised', 'pressed'],
    },
  },
})
