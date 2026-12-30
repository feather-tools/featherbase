import type { CommentKind } from './Conversation'
import { KIND_LOOK } from './CommentKind'
import { cx } from './cx'

/**
 * The four kinds of comment, at the top of the box one is written in (#1827). Quiet words, the chosen one tinted in its own
 * colour: the only line is the box's own (#1895).
 */
const TAB = 'inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors motion-reduce:transition-none @max-md:px-2'

export function KindTabs({ value, onChange, disabled }: { value: CommentKind; onChange: (kind: CommentKind) => void; disabled?: boolean }) {
  return (
    <div className="@container">
      <div role="group" aria-label="Kind" className="flex items-center gap-0.5 px-2 pt-2">
        {(Object.keys(KIND_LOOK) as CommentKind[]).map((kind) => {
          const { Icon, ink, tab } = KIND_LOOK[kind], chosen = kind === value
          return (
            <button key={kind} type="button" aria-pressed={chosen} disabled={disabled} onClick={() => onChange(kind)}
              className={cx(TAB, chosen ? tab : 'text-ink-muted hover:bg-fill hover:text-ink', 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus pointer-coarse:min-h-control')}>
              <Icon aria-hidden size={14} className={cx(chosen ? ink : 'text-ink-subtle', !chosen && '@max-md:hidden')} />{kind}
            </button>
          )
        })}
      </div>
    </div>
  )
}
