import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from './cx'

/** A long value shows its first five lines, with Show more / Show less only where it has more than that. */
export function LongValue({ children, className = 'whitespace-pre-line' }: { children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  // Until it is measured (and in a test, with no layout) assume it overflows.
  const [overflows, setOverflows] = useState(true)
  const ref = useRef<HTMLDivElement>(null)
  /** How high it is folded: open, it is measured against that, so Show less goes once it would hide nothing. */
  const folded = useRef(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      if (!open) folded.current = el.clientHeight
      if (folded.current > 0) setOverflows(el.scrollHeight > folded.current + 1)
    }
    measure()
    // A narrower pane needs more lines: what fitted may not any more.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(el)
    return () => observer?.disconnect()
  }, [open, children])
  return (
    <div className="flex flex-col items-start gap-1">
      <div ref={ref} className={cx('w-full', className, !open && 'line-clamp-5')}>{children}</div>
      {overflows && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="font-medium text-action hover:underline focus-visible:outline-2 focus-visible:outline-focus">
        {open ? 'Show less' : 'Show more'}
      </button>}
    </div>
  )
}
