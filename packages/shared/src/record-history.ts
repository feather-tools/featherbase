import type { SharingEntry } from './shares'

/** What a record's history says of a tag. */
export interface TagEntry { action: 'added' | 'removed'; tag: string }

/** #1922: why something was done to a record, said beside the change itself: what was done ("Linked"), the reason, who
 *  asked for it, and the ticket, by its number or as a link. */
export interface ReasonEntry { about: string; why?: string; asked_by?: string; ticket?: string }

/** #1942: a MotherDuck account given to this person, or taken from them. Its name is read when it is shown, by who may. */
export interface MotherDuckAccountEntry { action: 'linked' | 'unlinked'; account: string }
export const MOTHERDUCK_ACCOUNT = 'MotherDuck Account'

/** #1952: this person's record was merged into another (`merged_into`), took another in (`took_in`), or that was undone.
 *  `other` is the other person; `merge` is the merge's own id. */
export interface MergeEntry { action: 'merged_into' | 'took_in' | 'undone'; other: string; merge: string }

/** What a record's history says besides changes to its own values. The keys name each kind in `version.data`. */
export type BesideEntry = { sharing: SharingEntry } | { tag: TagEntry } | { reason: ReasonEntry } | { motherduck_account: MotherDuckAccountEntry } | { merge: MergeEntry }
