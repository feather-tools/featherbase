import {
  cloneElement,
  isValidElement,
  useId,
  useState,
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
} from 'react'
import { cx, recipe } from './cx'
import { Dropdown } from './Dropdown'
import { Eye, EyeOff, Search } from './icons'

/** The look of anything the user types into or picks from. */
export function inputClasses(className?: string): string {
  return recipe(
    cx(
      // #1797: white with a line, the one thing on a page that has one; focus turns the line blue and thicker, an error red.
      // The two sides apart, never px-3: an app's own stylesheet comes after the platform's, and its px-3 would take back
      // the room a field keeps for its icon (pl-10).
      'block w-full min-h-control rounded-control border border-border-control bg-surface pl-3 pr-3 text-control text-ink',
      'placeholder:text-ink-subtle hover:border-ink-muted focus:outline-hidden',
      'focus-visible:border-focus focus-visible:outline-1 focus-visible:outline-solid focus-visible:outline-offset-0 focus-visible:outline-focus',
      'disabled:cursor-not-allowed disabled:border-transparent disabled:bg-fill disabled:text-ink-muted aria-invalid:border-negative',
    ),
    className,
  )
}

/** The look of a field label. */
export function labelClasses(className?: string): string {
  return recipe('mb-1.5 block text-[13px] text-ink-subtle', className)
}

interface Described {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
}

/**
 * A labelled control with an optional hint and error. The label names the
 * control; the hint and the error describe it, so a screen reader reads them
 * with it.
 */
export function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode
  hint?: ReactNode
  error?: ReactNode
  className?: string
  children: ReactElement<Described>
}) {
  const auto = useId()
  const id = (isValidElement(children) && children.props.id) || auto
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [children.props['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined
  return (
    <div className={className}>
      <label htmlFor={id} className={labelClasses()}>
        {label}
      </label>
      {cloneElement(children, {
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : children.props['aria-invalid'],
      })}
      {hint && (
        <p id={hintId} className="mt-1.5 text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm font-medium text-negative">
          {error}
        </p>
      )}
    </div>
  )
}

export function TextInput({ className, type = 'text', ...rest }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input type={type} className={inputClasses(className)} {...rest} />
}

/** What makes a box of long text (#1797): as tall as its words, from two lines to a limit, then it scrolls. A browser
 *  that can't size a box by its words keeps the `rows` given and a handle to drag. */
export function growingClasses(field: string): string {
  // Longer than a one-line control even on a touch screen, so this height replaces that one outright.
  return cx(field.replace(/(^| )min-h-control(?= |$)/, ''), 'field-sizing-content min-h-16 max-h-80 resize-y supports-[field-sizing:content]:resize-none py-2')
}

/** A box for long text. `bare`: it is inside something that draws the line, and turns it blue. */
export function TextArea({ className, rows = 3, bare = false, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement>; bare?: boolean }) {
  const look = bare ? recipe('block w-full bg-transparent text-control text-ink placeholder:text-ink-subtle focus:outline-hidden', className) : inputClasses(className)
  return <textarea rows={rows} className={growingClasses(look)} {...rest} />
}

/** A choice from a list (Dropdown), in the kit's field style. */
export function Select({ className, ...rest }: ComponentProps<typeof Dropdown>) {
  return <Dropdown className={inputClasses(recipe('pr-9', className))} {...rest} />
}

/** A search box. `ref` reaches the input (a page's `/` shortcut focuses it). */
export function SearchInput({ className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { ref?: Ref<HTMLInputElement> }) {
  return (
    <div className="relative">
      <Search aria-hidden size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
      <input type="search" className={inputClasses(cx('pl-10', className))} {...rest} />
    </div>
  )
}

/** A password box with a show/hide control that says which state it is in. */
export function PasswordInput({ className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <input type={shown ? 'text' : 'password'} className={inputClasses(cx('pr-12', className))} {...rest} />
      <button
        type="button"
        aria-label="Show password"
        aria-pressed={shown}
        onClick={() => setShown((s) => !s)}
        className="absolute inset-y-0 right-0 inline-flex w-12 items-center justify-center rounded-r-control text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
      >
        {shown ? <EyeOff aria-hidden size={18} /> : <Eye aria-hidden size={18} />}
      </button>
    </div>
  )
}
