// #1661: sharing one record with one person, as the server answers it and the screens draw it.
import type { PersonLabel } from './person-label'

export type ShareMay = 'view' | 'edit'

/** One person a record is shared with. */
export interface RecordShare {
  id: string
  person: string
  name: string
  label?: PersonLabel
  may: ShareMay
  /** Its last day, YYYY-MM-DD; null when it has no end. */
  ends_on: string | null
  shared_by: string
  shared_by_name: string
  /** ISO instant. */
  shared_at: string
  /** Whether the asker may change it or take it back. */
  may_change: boolean
}

export interface RecordShares {
  /** The most the asker may give someone; null when they may not share the record. */
  may_give: ShareMay | null
  /** Why not, when part of the record is hidden from the asker. */
  why?: string
  /** The Table's label, for "everyone whose role reads …". */
  table_label: string
  /** The instance's own date today, YYYY-MM-DD: a share can't end before it. */
  today: string
  /** Everyone it is shared with now. Only for someone who may share it. */
  shares: RecordShare[]
  /** Who opens it without a person's share: its maker, and the people its app named. Only for someone who may share it. */
  already: { person: string; name: string; why: 'made it' | 'named by its app' }[]
  /** The share the asker opens it by, when that is how they open it. */
  mine: Pick<RecordShare, 'may' | 'ends_on' | 'shared_by' | 'shared_by_name' | 'shared_at'> | null
}

/** What a record's history says of a share. */
export interface SharingEntry {
  action: 'shared' | 'changed' | 'stopped'
  person: string
  may: ShareMay
  ends_on: string | null
}

/** What a record's history says besides changes to its own values. */
export type BesideEntry = { sharing: SharingEntry }
