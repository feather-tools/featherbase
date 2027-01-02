# ADR 0039: Every screen is built from six screen components

**Status:** Accepted (owner, 02-Jan-2027) · **Date:** 2027-01-02

## Context and Problem Statement

A survey on 02-Jan-2027 of the platform and of both companies' apps found three full record lists, two
boards, three card looks and many hand-made tables, and six ways to show one record, two pairs of them
sharing a name. An agent asked for a screen copies whichever it finds first, or makes another. The
owner: "Be only one way to display anything in the entire repo", and then: "Your job is to figure out
the minimal number of components. We can have beautiful components and UI layouts, but they should
cover needs rather than the agent cooking up many things."

Others have solved this the same way. SAP Fiori builds nearly every screen from six page types (list
report, object page, worklist, analytical list page, overview page, wizard). Odoo, Airtable, Notion,
Glide and Linear each arrive at the same handful of views: a list with several layouts, a record that
opens beside the list or as a page, and a dashboard of tiles; and, where they go further, a grid of
figures, a review queue and a feed.

## Decision

A screen, in the Admin and in every app, is built from these six components of `@featherbase/ui-kit`,
and from nothing else that does their job:

1. **Record List.** A collection of records: one frame (search, filters, groups, sort, saved views,
   actions on several, opening a record) with the layouts Table, Board and Cards. Calendar, Timeline
   and Tree are further layouts of the same list, added when a screen needs them.
2. **Record.** One record: its heading with status and actions, key facts, sections, related lists and
   activity. The same component is shown beside the list, as a whole page or in a window. Its fields
   are edited in place. A new record, a settings page and a wizard (the form in steps) are this
   component too.
3. **Figures Grid.** Rows by columns by a number, with totals, groups and tree rows, cells that may be
   edited, and a way from a figure to the records behind it. It is not the Record List: a cell is a
   sum, not a thing to open.
4. **Review Queue.** Records waiting for a decision: the list, the record beside it, the decisions,
   and the next one opening by itself. It is the Record List and the Record put together, not an
   engine of its own.
5. **Feed.** Entries in time order, grouped by day, with a place to write: comments, history,
   updates, an inbox, a day of work.
6. **Dashboard.** A page of tiles: numbers, charts, short lists, shortcuts, text, an embedded report.

Two parts are used inside them: the **Data List**, a plain table for what is not a record (settings
rows, a file's preview, a permissions table), and the **Capture bar**, a field that adds or runs (the
add box, a running timer).

What fits none of these is built only with the owner's yes, by name, as the UI rules already say for
any screen of one's own. The set grows when a real need shows that none of the six can carry: the
need is built into a component, for every screen, not beside it.

The names above are the words for prose. The kit's own export for each is named in the kit's index as
it is built; until a component exists, the nearest existing part is used and the gap is said.

## Consequences

- The older lists (the Admin's own list, the kit's `TableList`, the separate `Board`) and the several
  record views become the Record List and the Record, in steps, under #1819. Nothing a screen does
  today is taken away on the way: a feature moves into the component before the screen moves.
- A guard counts what is still hand-made or on an older part, per file, and each count may only go
  down, as the guards for controls and record links do.
- Runtime pages, a seventh way to make a screen, are removed (#2041). Prototypes are made of the same
  components (#2034).
- A client's apps follow the same rule. `featherbase validate` shows an app where it does not.

## Alternatives considered

- **Two only (Record List and Record), the rest later.** Smaller to agree, but the screens that are
  hand-made today are mostly figures, queues and feeds: without a named home for them, each stays an
  exception.
- **A dozen, as the larger libraries sell.** Gantt, map, diagram, file manager and chat have no screen
  asking for them here. They are added when one does.
