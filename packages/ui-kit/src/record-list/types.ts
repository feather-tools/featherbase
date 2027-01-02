// #1819: the pieces a list is drawn from. A plain list makes them all from its Table (PlainList.tsx); an app gives
// any of its own instead.
import type { ReactNode } from 'react'
import type { ListFilter, PageViewSettings, RecordLayout } from 'shared'
import type { EmptyDescriptor } from '../EmptyState'
import type { ColumnKind } from '../TableLook'
import type { SortKey } from './rules'

export type RecordRow = { row_id: string }

/** The room the list has now, and how it shows: what a column or a card may go by. */
export interface ListRoom {
  /** How wide the list is drawn, in pixels, without the record beside it. */
  width: number
  /** Whether something is open beside it. */
  beside: boolean
  phone: boolean
  layout: RecordLayout
  group: string
}

export interface RecordColumn<R> {
  /** Its name, which a sort goes by. The column the list is grouped by, by the same name, has nothing to sort. */
  name: string
  label: string
  icon?: ReactNode
  /** As CSS says it (`8rem`, `24%`); columns without one share what is left. */
  width?: string | ((room: ListRoom) => string | undefined)
  /** Whether there is room for it. */
  shows?: (room: ListRoom) => boolean
  /** Only the heading's icon, where its words don't fit. */
  small?: (room: ListRoom) => boolean
  /** A column of one control, such as a tick: its heading is only for a screen reader. */
  bare?: boolean
  kind?: ColumnKind
  /** A heading over this column and those next to it that say the same, such as Quantity over Target and Actual. */
  over?: string
  /** What the column says for several rows together: a group's, beside its name, and the whole list's in `totalRow`. Work
   *  a rate out from the rows, never from their rates. The first column has the name there, and no total. */
  total?: (rows: R[], room: ListRoom) => ReactNode
  /** What a sort goes by. Without it the column does not sort. */
  sort?: (row: R) => SortKey
  newestFirst?: boolean
  cell: (row: R, room: ListRoom) => ReactNode
}

/** One side of a grid: what it is, and where a row belongs on it. */
export interface GridSide<R> { label: string; by: (row: R) => string; /** Unsaid, by name. */ order?: readonly string[] }
/** The list as a grid. Keep it the same object between renders. */
export interface RecordGrid<R> {
  down: GridSide<R>
  across: GridSide<R>
  /** What a box says for its rows. Work a rate out from the rows, never from their rates. */
  says: (rows: R[]) => ReactNode
  /** The box's colour. What it says has to say the same without it. */
  tone?: (rows: R[]) => 'positive' | 'caution' | 'negative' | undefined
  /** The name of the last row and column, for everything together. Without it there is none. */
  total?: string
  /** What pressing a box, or a name on either side, does: the page shows those rows, say. */
  onPick?: (at: { down?: string; across?: string }) => void
}

/** One group: a band in the table, a column on the board. */
export interface RecordGroup<R> {
  key: string
  /** Without a title its rows have no band. */
  title: string
  /** How the title is drawn, where it is more than words. */
  heading?: ReactNode
  /** What its rows have in common, for a drop. */
  value?: unknown
  rows: R[]
  /** What stands in its place while it has no rows. Unsaid, only its band. With no row in any group, those with a title
   *  and words of their own are drawn; otherwise the list says that it is empty. */
  empty?: ReactNode
  testid?: string
}

/** Where a menu opens, in the window. */
export interface Anchor { left: number; top: number; bottom: number }

/** One way to group the list; `none` is no groups. The page decides which groups there are, and their order. */
export interface RecordGrouping<R> {
  name: string
  label: string
  icon?: ReactNode
  groups: (rows: R[], at: { board: boolean }) => RecordGroup<R>[]
  /** What a card dropped on another group does. It saves, or asks first: nothing has changed until it does. */
  drop?: (row: R, group: RecordGroup<R>, at: Anchor) => void
  /** Whether this person may move the row. Unsaid, every row. */
  mayDrop?: (row: R) => boolean
}

/** What is open and how the list shows, as the page's address has it. `layout` and `group` are null unless it says. */
export interface ListPlace { open: string | null; full: boolean; layout: RecordLayout | null; group: string | null }

/** What the open record may do with its place. */
export interface RecordAt {
  /** It has the whole page. */
  full: boolean
  phone: boolean
  close: () => void
  /** The whole page, or beside the list again. */
  setFull: (full: boolean) => void
}

/** The list as its header sees it. */
export interface ListAt {
  room: ListRoom
  /** The header is short of room: words that have an icon go. */
  short: boolean
  /** Shorter still: what does not fit goes on a second line. */
  thin: boolean
  /** Something was just added: a search ends, so that it is seen, and its row is marked, scrolled to and opened where
   *  records open beside the list. Its id, or the row that comes in next. An AddBox says so by itself. */
  added: (id?: string) => void
  /** Lets go of this person's choices here, so that the list opens as the site's default has it. None while they have
   *  chosen nothing. */
  toDefault?: () => void
}

/** The page's own parts of the line above the list, from left to right. */
export interface ListHeader {
  /** In place of the list's name and icon. */
  heading?: ReactNode
  /** Beside the name: how many there are, say. */
  note?: ReactNode
  /** The box that adds a row. */
  entry?: ReactNode
  /** Between the search and the grouping. */
  controls?: ReactNode
  /** At the end. */
  more?: ReactNode
  /** A line of its own, under the rest. */
  under?: ReactNode
}

/** The picked rows, for what can be done to them. */
export interface PickedRows<R> { rows: R[]; clear: () => void }

/** What a page may say about the list of a Table, over what the list works out from the Table itself. */
export interface TablePieces extends Partial<Omit<RecordListPieces<PlainRow>, 'table' | 'rows' | 'find'>> {
  table: string
  /** Conditions the list always keeps. */
  where?: readonly ListFilter[]
  /** The box at the top that adds a row: there for whoever may add one, where the Table numbers its rows itself. False:
   *  none. `fields`: the further fields it offers, in place of the list's first few. */
  adds?: false | { fields?: readonly string[] }
  /** What a card dropped on another group does, in place of saving. `save` is the ordinary save: call it at once, or once
   *  the person has answered. Nothing has changed until then. */
  onDrop?: (drop: { row: PlainRow; grouping: string; value: unknown; at: Anchor; save: () => Promise<boolean> }) => void
}
/** A row as the Table keeps it. */
export type PlainRow = RecordRow & Record<string, unknown>

/** A list with all its pieces. */
export interface RecordListPieces<R extends RecordRow> {
  /** Which list this is: what a person last chose here, and the site's default, are kept by this name. */
  name: string
  /** The Table its rows are of. Unsaid (with `record={false}`), the list asks the server nothing about it: for rows the
   *  viewer may see here but may not read as records. */
  table?: string
  /** The Table its rows are starred in, where that is another: a view's own Table. */
  starTable?: string
  /** The list's name on the page. */
  label: string
  icon?: ReactNode
  /** The list is part of another page, which has the page's heading. */
  inner?: boolean
  /** Back to where it was opened from. */
  back?: { label: string; go: () => void }

  /** Its rows, in its own order. As a function it is told whether somebody searches, for rows only a search reaches. */
  rows: R[] | ((searching: boolean) => R[])
  /** A row's name. */
  nameOf: (row: R) => string
  /** A record by its number, also one that is not in the list, for a link to it. */
  find?: (id: string) => R | undefined
  columns: RecordColumn<R>[]
  /** The first is what the list starts with, unless `start` says. */
  groupings?: RecordGrouping<R>[]
  layouts?: readonly RecordLayout[]
  /** Its rows two ways at once, such as stores by category. With it the grid is one of the layouts. */
  grid?: RecordGrid<R>
  /** More rows than this are not drawn one by one, and `instead` is said: a browser slows down with thousands. A grid, and
   *  a search or filter that leaves fewer, still show. */
  most?: { rows: number; instead: EmptyDescriptor }
  /** Rows closer together, for a long table of figures. */
  closeRows?: boolean
  /** What the table's last row is called, such as "Total": the totals of every row shown. Without it there is none. */
  totalRow?: string
  /** The least width of the first column, as CSS says it. With it the table scrolls sideways where its columns need more
   *  room than there is, and the first stays. That one takes what the others leave, so it has no width of its own; one of
   *  the others without a width has 6rem. */
  holdsFirst?: string
  /** Its groups keep an order of their own, such as what happened last: nothing sorts it. */
  fixedOrder?: boolean
  /** How the list opens for whoever has chosen nothing, where the site has no default for this page. */
  start?: PageViewSettings
  /** Whether it may open its first row by itself. */
  opensFirst?: boolean
  /** Lists that share this name open with or without their first row together. */
  besideFor?: string

  /** What a search looks through. Without it there is no search. */
  search?: (row: R) => readonly (string | null | undefined)[]
  /** What the search box says, such as "Search name or code". */
  searchLabel?: string
  /** What a card says: on the board, in the cards layout and on a phone. */
  card: (row: R, room: ListRoom) => ReactNode
  /** The open record: beside the list, or on the whole page. Unsaid, its number, title, fields and comments. False: a
   *  list with no record beside it, whose rows open nothing; what is a link in them still is one. It is as tall as its
   *  rows, so that it sits among other things on a page. */
  record?: false | ((row: R, at: RecordAt) => ReactNode)
  /** What a record is called here, for a screen reader. */
  recordLabel?: string
  /** Something else in the open record's place, such as a form for a new one. No row is marked. As a function it is given
   *  what opens the record it made, also where a search would hide that. */
  instead?: ReactNode | ((show: (id: string) => void) => ReactNode)
  /** Whether something in the open record is written and not saved: the list then does not open the next one by itself. */
  writing?: () => boolean
  /** What happens once the open record leaves the list. Unsaid, the next one opens. `close`: nothing opens by itself, for a
   *  page where it is easy to act on the wrong record, such as one that gives access. */
  whenGone?: 'close'
  header?: ListHeader | ((at: ListAt) => ListHeader)
  empty: EmptyDescriptor
  /** What is said where a link names a record that is not here. */
  missing?: EmptyDescriptor

  /** What can be done to picked rows, in the place of the headings. Without it no row can be picked. */
  picked?: (picked: PickedRows<R>) => ReactNode
  /** The picked rows are let go whenever this is another value: what was last done, say. */
  settled?: unknown

  /** What is open, where the page keeps that in an address of its own. Unsaid, the list keeps it while the page is there. */
  place?: ListPlace
  /** `replace`: not a step for Back. */
  onMove?: (to: Partial<ListPlace>, replace: boolean) => void
  /** Something is open inside the record: the list steps aside, and leaves the keys to it. */
  aside?: boolean

  testid?: string
  rowTestid?: string
}
