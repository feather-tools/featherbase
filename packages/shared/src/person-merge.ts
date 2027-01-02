// #1952: merging one person's record into another. What the server answers and the screen shows.
import type { PersonLabel } from './person-label'

/** One of the two records, as the manager compares them. */
export interface MergeSide {
  id: string
  name: string
  /** Name · code · role · place, as this viewer may see it. */
  label: PersonLabel | null
  email: string | null
  username: string | null
  enabled: boolean
  /** Each way in: the method's name, the name it is known by there, and whether it is an invite not yet taken up. */
  sign_ins: { method: string; name: string | null; waiting: boolean }[]
  employee_codes: string[]
  /** Whether an employee record is on this one. */
  employee_record: boolean
  roles: string[]
  last_sign_in: string | null
}

export interface MergePreview {
  close: MergeSide
  keep: MergeSide
  /** Why these two cannot be merged; null when they can. */
  refused: string | null
  /** Things to know before confirming. */
  notes: string[]
  /** 'swap': the record about to be closed is the one with the employee record, so keep that one instead. */
  suggestion: 'keep' | 'swap' | null
  /** Per Table: the rows that would move, and those the kept person has the like of already. */
  moves: { what: string; rows: number; already_there: number }[]
}

export interface MergeInto { merge: string; kept: string; closed: string; moved: number; left: number }
export interface MergeUndone { merge: string; kept: string; closed: string; restored: number; not_restored: { what: string; rows: number }[] }

interface Named { id: string; name: string; label: PersonLabel | null }
/** What a person's page needs to offer a merge, or its undo. */
export interface MergeState {
  may_merge: boolean
  merged_into: Named | null
  merge: { id: string; at: string; by: Named; may_undo: boolean } | null
}
