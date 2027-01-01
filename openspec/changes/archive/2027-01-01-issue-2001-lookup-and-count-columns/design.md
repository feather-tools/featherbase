## Context

Every column today is stored, or is layout. #2001 adds two that are worked out from another Table. The decisions below were delegated by the owner (1-Jan-2027) and are recorded in the issue.

```mermaid
flowchart LR
  list[List or row read] --> scoped[The Table's own scoped read]
  scoped --> expr[Worked-out column: one scalar subquery]
  expr --> other[The other Table's scoped read, as the viewer]
  other --> rights[Table right, column tiers, row rules, Data Scopes]
```

## Decisions

### 1. Worked out in SQL at read time, nothing stored

A Lookup or Count is a scalar subquery in the read's own statement. **Rejected: storing the value and recalculating it when the other row changes.** Stored values allow indexes, search and charts, but need a recalculation path for every write, import and retirement on the other Table, and a stored value is one value for everyone: it cannot be the viewer's own answer, which access needs (decision 2).

### 2. The other Table is read as the viewer, by the read every list uses

The subquery's rows and columns come from the other Table's `scopedWhere` for the viewer: the read that already decides a list, a count and a `related` filter. So the Table right, column tiers, own-rows columns, row rules and Data Scopes apply with no second copy of any rule. Whatever it refuses makes the value empty. **Rejected: reading as the system and checking afterwards** (what the identity line of a link does through row titles): that is a second query per page and a second place for the rules. **Consequence:** a linked row a person reaches only through a share is not looked up; a share is not part of a list read today either.

### 3. Empty, never refused, and never 0, when the viewer may not read

A list with one such column must still open for someone who cannot read the other Table. A Count of rows the viewer may not read at all is empty, not 0: 0 is a fact about the data. **Rejected: refusing the read**, and **leaving the column out of the Table's description for that viewer**, which would make the list's shape differ per person.

### 4. Two column types, declared by flat properties

`Lookup` with `lookup_reference` and `lookup_column`; `Count` with `count_table`, `count_reference` and `count_filters`. **Rejected: one "computed" JSON property**, which hides from `featherbase validate`, the Table's own editing and an app's author what is required of each; and **reusing `reference_table`**, which every link-walking piece of the platform (back-links, purge, rename) reads as a real link.

### 5. One hop

A Lookup names a stored column of the linked Table, never another Lookup or a Count. Two hops multiply the access question (each hop's rights) and the cost per row; the `related` filter already caps hops for the same reason.

### 6. The subquery is wrapped so a Table can look up or count itself

The other Table's rows are read in an inner derived table, and matched to the row in a layer outside it. A Table linking to itself (a task's parent task) would otherwise match its own columns instead of the outer row's.
