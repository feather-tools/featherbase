import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from './cx'

/** A long value clamped to its first lines, with Show more / Show less where it has more. */
export function LongValue({ children, lines = 3, className = 'whitespace-pre-line' }: { children: ReactNode; lines?: 2 | 3; className?: string }) {
  const [open, setOpen] = useState(false)
  // Until it is measured (and in a test, with no layout) assume it overflows.
  const [overflows, setOverflows] = useState(true)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && !open && el.clientHeight > 0) setOverflows(el.scrollHeight > el.clientHeight + 1)
  }, [open, children])
  return (
    <div className="flex flex-col items-start gap-1">
      <div ref={ref} className={cx(className, !open && (lines === 2 ? 'line-clamp-2' : 'line-clamp-3'))}>{children}</div>
      {overflows && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="font-medium text-action hover:underline focus-visible:outline-2 focus-visible:outline-focus">
        {open ? 'Show less' : 'Show more'}
      </button>}
    </div>
  )
}
