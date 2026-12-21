## Context

A grant's `scope_mode` is `all` or `creator`. About forty places judge a row by comparing its `created_by` with the reader: some in SQL (lists, counts, search), some on one loaded row (opening, saving, deleting).

```mermaid
flowchart LR
  Def[featherbase.json grant] --> P[Permission + its person columns]
  P --> G[permissionGrants]
  G --> O[own-rows.ts: is this row theirs?]
  O -- as SQL --> L[lists, counts, search, history, files]
  O -- on one row --> R[open, save, delete, capabilities, live updates]
```

## Decisions

### D1. The own-rows rule is widened; no second rule is added

A `creator` grant may list `person_columns`. A row is a person's own when they created it or one of those columns names them. Rejected:

- **A new `scope_mode` such as `assignee`.** The creator must keep the row, so every app would need two grants per operation, and every place that asks "own rows only?" would have to learn a third answer.
- **A rule on the Table, for every grant on it** (what draft PR 1464 designs, with places and rows reached through other rows). It answers a wider question, "which rows does this Table show anyone", and makes every Table state one. A grant already says who and which operation, which is what read and update but not delete needs. The two can live together: that rule narrows what a grant reaches.
- **Sharing the row with the person when it is assigned.** A share is written by code or by hand, must be taken back on every reassignment, and opens every column.

### D2. The check takes the stored row, not its creator

The checks took the creator's id as text. They now take the row itself, so TypeScript finds every caller that would judge by the creator alone, and a caller that has no row to pass says so with an empty one ("nobody's row"). An update is judged on the row as stored, before the values sent are looked at. A row passed without the column counts as not naming the person: it fails closed.

### D3. The columns are stored by identity, in the table that already holds a grant's columns

Permission gets a second sub-table column, `person_columns`, whose rows go in Permission Column. A renamed column is followed, since the row holds the column's id. A removed column's row goes with it (the foreign key already there), so the grant falls back to the creator alone: it narrows, never widens. The type is checked again on every read, so a column that stops being a link to Person stops counting. Rejected: a text list of names, which a rename would silently break and a new column of the same name would silently revive.

### D4. Columns reached by only some own rows

Two grants can count different people and reach different columns. A column is then shown only on the rows its own grants cover, worked out per column. A question about a whole list ("may this reader filter by that line item?") is answered for the row they reach least.

### D5. Handing a row away

The person named may name someone else if they may change that column. They lose the row in the same save: the reply holds its id and time stamps only, and opening it afterwards is refused as for anyone. An app that does not want this gives the role two own-rows grants: the creator's reaches every column, the one naming people leaves this column out. An upgrade that changes one gives the other again, since an instance tells an app's grants apart by role, Table and operation only.

### D6. Live updates are checked per row only for grants that name people

A subscriber whose own rows include named people gets an update only for a row they can open at that moment, and no notice of a deletion, as a Table about places does. Grants limited to the creator alone keep today's behaviour, where the event (a row id, no data) reaches every reader of the Table. Rejected: changing that here, since existing grants must behave as before.

## Left as it is

- **Places, Data Scope and mandatory privacy** still narrow the row for the person named. Their own "a row they wrote is theirs" clauses stay about the writer.
- **Connected Tables** still refuse own-rows grants: they have no creator to compare.
- **Sub-tables** cannot carry the setting; their rows follow the row that holds them.

## Known limits

- An upgrade that drops a person column and adds another of the same name in one step loses the setting until the next change to that grant: the grant falls back to the creator alone.
- A person who hands a row away on its form sees "You can't open this" straight after saving, because the page reads the row again.
- Import history (Import Log) stays limited to the person who ran the import.
