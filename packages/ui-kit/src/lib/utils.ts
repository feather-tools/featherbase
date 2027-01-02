// shadcn's class joiner (https://ui.shadcn.com/docs/installation/manual), taught the kit's own sizes (../../cn.config.mjs).
// Its rules are worked out ahead into ./cn-rules, so a page neither loads the code that does it nor waits for it (#2017).
// For shadcn's files in ../ui only: the kit's own parts keep `cx` and `recipe` (../cx.ts), which also hold the touch sizes.
import { createCn } from 'cn/engine'
import rules from './cn-rules'

export const cn = createCn(rules)
