// #1242 (admin-lists 6): a list's pages, "1–20 of 120" on the left, then Prev and Next. #1665: the UI kit's, so the
// Admin's list and a package page's list turn their pages alike.
import { buttonClasses } from './Button'
import { fmtCount } from './format'

/** The pager's "1–20 of 1,23,456", counts Indian-grouped. */
export function pageRange(start: number, pageSize: number, total: number): string {
  return `${fmtCount(total === 0 ? 0 : start + 1)}–${fmtCount(Math.min(start + pageSize, total))} of ${fmtCount(total)}`
}

/** #1623: drawn only when there is another page, or this one is not the first (Codex review, round 8); one page
 *  needs none of it. `onStart` gets the first row of the page to show. */
export function ListPager({ start, pageSize, total, onStart }: { start: number; pageSize: number; total: number; onStart: (start: number) => void }) {
  if (!(total > pageSize || start > 0)) return null
  return (
    <div className="mt-3 flex items-center gap-3 text-sm">
      <span className="text-[13px] text-ink-subtle" data-testid="page-info">
        {pageRange(start, pageSize, total)}
      </span>
      <button
        disabled={start === 0}
        onClick={() => onStart(Math.max(0, start - pageSize))}
        data-testid="prev-page"
        className={buttonClasses({ className: 'disabled:opacity-40' })}
      >
        Prev
      </button>
      <button
        disabled={start + pageSize >= total}
        onClick={() => onStart(start + pageSize)}
        data-testid="next-page"
        className={buttonClasses({ className: 'disabled:opacity-40' })}
      >
        Next
      </button>
    </div>
  )
}
