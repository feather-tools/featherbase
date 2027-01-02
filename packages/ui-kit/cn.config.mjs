// The kit's own sizes (src/theme.css), for shadcn's class joiner (src/lib/utils.ts). Untaught, it takes `text-control`
// for a colour and drops it beside `text-ink`. After a change here: pnpm --filter @featherbase/ui-kit class-rules
export default {
  extend: {
    theme: {
      text: ['control'],
      radius: ['card', 'control'],
      spacing: ['control', 'control-x', 'touch'],
      shadow: ['panel', 'raised', 'pressed'],
    },
  },
}
