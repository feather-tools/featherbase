// The same signs and colours as Projects (projects/src/layouts/concepts.tsx).
// The one place that says how each thing looks: its icon and its colour. Every heading, menu, band, pill, card and page
// title asks for it here by name, so a change here shows everywhere. (The shared sidebar draws its own icons, from
// Featherbase's list of names: App.tsx.)
import type { ComponentType, ReactNode } from 'react'
import { CalendarDays, Check, Clock, Hash, Inbox, LayoutDashboard, List, ListChecks, Lock, Rows3, Target, UserRound, X, cx } from '@featherbase/ui-kit'
import type { Sign } from './logic'

type Drawing = ComponentType<{ size?: number; className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>
/** Drawings from the same family (lucide) that Featherbase's kit does not have yet. Swap each for the kit's once it does. */
const own = (lines: ReactNode): Drawing => ({ size = 24, strokeWidth = 2, ...rest }) =>
  <svg {...rest} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">{lines}</svg>
const Tag = own(<><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" /><circle cx="7.5" cy="7.5" r=".5" fill="currentColor" /></>)
const Flag = own(<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528" />)
const Play = own(<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />)
const Pause = own(<path d="M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />)
const Circle = own(<circle cx="12" cy="12" r="10" />)
const UserRoundCheck = own(<><path d="M2 21a8 8 0 0 1 13.292-6" /><circle cx="10" cy="8" r="5" /><path d="m16 19 2 2 4-4" /></>)

const LOOKS = {
  status: [Target, 'text-group-indigo'], person: [UserRound, 'text-group-violet'], urgent: [Flag, 'text-negative'], type: [Tag, 'text-group-amber'], raiser: [UserRound, 'text-group-teal'],
  updated_at: [Clock, 'text-group-blue'], added: [CalendarDays, 'text-group-teal'], all: [Inbox, 'text-group-blue'], mine: [ListChecks, 'text-group-teal'],
  raised: [UserRound, 'text-group-teal'], nobody: [UserRound, 'text-ink-subtle'], number: [Hash, 'text-ink-subtle'],
  notUrgent: [Flag, 'text-ink-subtle'], none: [List, 'text-ink-subtle'], table: [Rows3, 'text-ink-subtle'], board: [LayoutDashboard, 'text-ink-subtle'],
} satisfies Record<string, [Drawing, string]>
export type Concept = keyof typeof LOOKS

/** Each kind of status: a plain sign, in the colour of its pill. */
const STATUS_LOOKS: Record<Sign, [Drawing, string]> = {
  Open: [Circle, 'text-caution'], Assigned: [UserRoundCheck, 'text-action'], 'In Progress': [Play, 'text-positive'], 'On Hold': [Pause, 'text-negative'], Done: [Check, 'text-opportunity'],
  Closed: [Lock, 'text-missing'], Cancelled: [X, 'text-missing'],
}

const draw = ([Drawn, colour]: [Drawing, string], name: string, size: number, className?: string) =>
  <span className={cx('inline-grid shrink-0 place-items-center', colour, className)} data-icon={name} aria-hidden><Drawn size={size} strokeWidth={2} aria-hidden /></span>
export const Icon = ({ of, size = 15, className }: { of: Concept; size?: number; className?: string }) => draw(LOOKS[of], of, size, className)
export const StatusIcon = ({ kind, size = 15, className }: { kind: Sign; size?: number; className?: string }) => draw(STATUS_LOOKS[kind], `status-${kind}`, size, className)
