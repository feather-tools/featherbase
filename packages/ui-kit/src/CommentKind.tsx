import type { ComponentType } from 'react'
import type { CommentKind } from './Conversation'
import { cx } from './cx'
import { CircleHelp, Gavel, MessageCircle, StickyNote } from './icons'

// #1826: what each kind of comment looks like, on a record and in the box it is written in (#1827).

interface KindLook {
  Icon: ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>
  /** The colour of its word and icon. */
  ink: string
  /** What is drawn round it, with the room inside. `--tools`: where what shows on hover starts, so that it ends with the
   *  name's line and never covers the words below. */
  frame: string
  /** Its tab, while it is what is being written. */
  tab: string
  /** The one line round the box it is written in, while somebody writes there: a field's blue, or the kind's own colour. */
  box: string
}

export const KIND_LOOK: Record<CommentKind, KindLook> = {
  Comment: { Icon: MessageCircle, ink: 'text-ink', frame: '[--tools:-4px] px-4', tab: 'bg-action-tint text-ink', box: 'has-[textarea:focus-visible]:border-focus' },
  Question: { Icon: CircleHelp, ink: 'text-chip-violet-ink', frame: '[--tools:-2px] border-l-3 border-chip-violet-ink py-0.5 pr-4 pl-[13px]', tab: 'bg-chip-violet text-chip-violet-ink', box: 'has-[textarea:focus-visible]:border-chip-violet-ink' },
  Note: { Icon: StickyNote, ink: 'text-chip-teal-ink', frame: '[--tools:4px] rounded-control border-[1.5px] border-dotted border-chip-teal-ink py-2 pr-4 pl-3.5', tab: 'bg-chip-teal text-chip-teal-ink', box: 'has-[textarea:focus-visible]:border-chip-teal-ink' },
  Decision: { Icon: Gavel, ink: 'text-chip-blue-ink', frame: '[--tools:4px] rounded-control border border-l-4 border-chip-blue-ink py-2 pr-4 pl-3', tab: 'bg-chip-blue text-chip-blue-ink', box: 'has-[textarea:focus-visible]:border-chip-blue-ink' },
}

/** A comment's kind, as a word in its colour with its icon. */
export function KindWord({ kind }: { kind: CommentKind }) {
  const { Icon, ink } = KIND_LOOK[kind]
  return <span className={cx('inline-flex shrink-0 items-baseline gap-1 font-semibold', ink)}><Icon aria-hidden size={15} className="self-center" />{kind}</span>
}
