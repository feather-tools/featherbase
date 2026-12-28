import type { SharingEntry } from './shares'

/** What a record's history says of a tag. */
export interface TagEntry { action: 'added' | 'removed'; tag: string }

/** What a record's history says besides changes to its own values. The keys name each kind in `version.data`. */
export type BesideEntry = { sharing: SharingEntry } | { tag: TagEntry }
