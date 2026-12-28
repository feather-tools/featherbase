import { cx } from './cx'
import { Star } from './icons'

const NOT_READ = 'Your stars could not be loaded. Press to try again.'

/**
 * A person's own star on a record (#1650), on its row and on its page: amber and filled when it is on, a grey outline
 * when it is off. A toggle with one name ("Star: Buy milk"), so a screen reader says which record, and on or off.
 *
 * It only draws and asks: the caller holds the star, and changes it in `onChange`.
 */
export function StarButton({ on, name, onChange, disabled = false, onRetry, size = 'row' }: {
  on: boolean
  /** The record's readable name. */
  name: string
  onChange?: (on: boolean) => void
  /** The star is not known yet: it answers to nothing. */
  disabled?: boolean
  /** The person's stars could not be read: the star says so, and a press asks for them again. */
  onRetry?: () => void
  /** `row` in a list, `title` beside a record's title. */
  size?: 'row' | 'title'
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={onRetry ? `Star: ${name}. ${NOT_READ}` : `Star: ${name}`}
      title={onRetry ? NOT_READ : on ? 'Remove Star' : 'Star'}
      data-testid="star"
      disabled={disabled}
      onClick={() => (onRetry ? onRetry() : onChange?.(!on))}
      className={cx(
        // The star is small; the button around it is the target, and reaches past it.
        '-m-2 inline-flex shrink-0 items-center justify-center rounded-control p-2 align-middle hover:text-group-amber focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-default',
        on ? 'text-group-amber' : 'text-ink-subtle',
      )}
    >
      <Star aria-hidden size={size === 'title' ? 20 : 16} className={on ? 'fill-current' : undefined} />
    </button>
  )
}
