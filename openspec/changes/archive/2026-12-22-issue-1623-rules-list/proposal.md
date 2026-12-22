## Why

#1632 lets a package add a rule to a Table that is not its own, and the server answers which packages do, in the order they run. Nobody can see them yet: a save refused by another package's rule is a surprise. Issue #1623, item 11a, as the owner's changed drawing.

## What Changes

- Table Settings lists the rules other packages add to the Table, one line per package, in the order they run after the Table's own: the package (a link to it), what it checks on each save, what it refuses, and a mark when its package is off and the rule does not run.
- Anyone who may read the Table sees the list, including someone who may not change how it is built. A Table no package adds a rule to has no list.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `list-view`: Table Settings shows the rules other packages add to the Table.

## Impact

- Admin: one more list on Table Settings, read from `GET /api/table_def/:name/rules`. No server change.
