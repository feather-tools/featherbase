import { cx } from './cx'
import { Check } from './icons'

/**
 * A yes/no a person changes with one click, such as a task's "Done" in a list:
 * round, and green when ticked, so it never reads as the square box that picks
 * rows. A real checkbox underneath: Space ticks it, and `label` names it.
 *
 * `disabled` greys it and it answers to nothing. `saving` shows the new state
 * and ignores clicks, but keeps the keyboard's place, which `disabled` loses.
 */
export function RoundTick({ checked, label, onChange, disabled = false, saving = false, testid = 'round-tick' }: {
  checked: boolean
  label: string
  onChange?: (checked: boolean) => void
  disabled?: boolean
  saving?: boolean
  testid?: string
}) {
  return (
    // The circle is small; the label around it is the target, and reaches past the circle.
    <label className={cx('relative -m-2 inline-flex shrink-0 items-center justify-center p-2 align-middle', disabled ? 'cursor-default' : 'cursor-pointer')}>
      <input
        type="checkbox"
        aria-label={label}
        aria-busy={saving || undefined}
        data-testid={testid}
        checked={checked}
        disabled={disabled}
        onChange={(e) => { if (!saving) onChange?.(e.target.checked) }}
        className="peer absolute inset-0 m-0 size-full cursor-[inherit] opacity-0"
      />
      <span
        aria-hidden
        className={cx(
          'grid size-5 place-items-center rounded-full border-[1.5px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
          disabled
            ? checked ? 'border-ink-subtle bg-ink-subtle text-surface opacity-60' : 'border-border bg-subtle'
            : checked ? 'border-positive bg-positive text-surface' : 'border-border-control bg-surface peer-hover:border-positive peer-hover:bg-positive-tint',
        )}
      >
        {checked && <Check size={13} strokeWidth={3} />}
      </span>
    </label>
  )
}
