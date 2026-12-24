import type { CommentKind } from './Conversation'
import { KIND_LOOK } from './CommentKind'
import { cx } from './cx'

/**
 * The four kinds of comment as tabs on top of the box one is written in (#1827). Drawn as folder tabs: the chosen one is
 * the box's own colour and joins it. The owner has yet to choose between this and the chosen kind in solid colour; the
 * look is these classes and nothing outside this file.
 */
const STRIP = 'flex items-end rounded-t-[inherit] border-b border-border-control bg-fill px-2 pt-1.5'
const TAB = 'relative -mb-px inline-flex min-h-8 items-center gap-1.5 rounded-t-control border border-b-0 px-3 text-[13px] font-medium whitespace-nowrap @max-md:px-2'
const CHOSEN = 'border-border-control bg-surface font-semibold shadow-[inset_0_3px_0_currentColor]'
const OTHER = 'border-transparent text-ink hover:bg-fill-hover'

export function KindTabs({ value, onChange, disabled }: { value: CommentKind; onChange: (kind: CommentKind) => void; disabled?: boolean }) {
  return (
    <div className="@container rounded-t-[inherit]">
      <div role="group" aria-label="Kind" className={STRIP}>
        {(Object.keys(KIND_LOOK) as CommentKind[]).map((kind) => {
          const { Icon, ink } = KIND_LOOK[kind], chosen = kind === value
          return (
            <button key={kind} type="button" aria-pressed={chosen} disabled={disabled} onClick={() => onChange(kind)}
              className={cx(TAB, chosen ? cx(CHOSEN, ink) : OTHER, 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus pointer-coarse:min-h-control')}>
              <Icon aria-hidden size={15} className={cx(ink, !chosen && '@max-md:hidden')} />{kind}
            </button>
          )
        })}
      </div>
    </div>
  )
}
