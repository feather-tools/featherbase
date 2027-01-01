# ADR 0019: Retiring a row is a platform standard

**Status:** Accepted · **Date:** 2026-11-04 · **Issue:** [#859](https://github.com/siraj-samsudeen/featherbase/issues/859)

## Context

A row with history, comments, attachments, shares or links cannot be deleted (#321), and that
rule protects the audit trail. People still need to take such a row out of use: a sample plant
mirrored from SAP, a Business Unit superseded during setup. Left to each Table's designer, every
Table would grow its own "active" column, with its own name and no reason, and every picker would
need to know about it.

## Decision

Retiring is one mechanism for every Table that stores its own rows. Three standard columns,
`retired_at`, `retired_by` and `retired_reason`, sit beside `created_at` and the others, and their
names are reserved. Retire and Reactivate are engine row actions: retire needs the delete right,
reactivate the write right (or having retired it), and a reason may be given. The server's list reads (list, count,
group count, aggregate, summary) leave retired rows out unless the request asks for them; the
permission predicate, `related` filters and scope providers do not, so retiring never changes
access. Each retire and reactivate is a history entry.

**Changed 01-Jan-2027 (#1966).** The owner: "We can just say everything is deleted, and then inside, we just
archive. … Every button should be just called 'Delete'." So on a person's own Tables and an app's Tables,
Delete is this retirement: it is never refused for what the row has gathered, no reason is asked, and the
screens say Delete, Deleted and Restore. The rule this ADR began from (a row with history cannot be deleted)
now holds only for a row removed outright, which is what an Undo of adding one asks for (`as_if_never`). The
platform's own records keep Retire and Reactivate, and their own ends. So does a Table whose rows, or nested
rows, decide who reaches what (`decides_scope`): retiring never changes access, so a Delete that only retired
such a row would say "deleted" and end nothing. There a Delete removes the row, as before.
What reads rows unasked treats a deleted row as gone: a filter by the rows that link here ("has an order"), the
lines of a deleted order, search, jobs, master sync, imports, change requests and workflow. A scope provider still sees
a retired row, but not one that somebody deleted, whatever its Table has become since. Whoever deleted a row may
bring it back, only where a Delete keeps the row.

## Consequences

A Table's own active flag, such as `is_active` loaded from a source system, stays the source's
data; retirement is the Featherbase curator's decision and survives loads. A new caller of the
list reads that needs retired rows must ask for them. Sub-tables, Settings tables and Tables
connected to an outside database cannot retire rows until a later decision says how.
