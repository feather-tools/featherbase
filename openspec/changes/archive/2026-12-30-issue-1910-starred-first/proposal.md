## Why

Every record can be starred, but the star shows only where a page places it, so most apps have none. And nobody can have what matters to them at the top of a list, such as one project out of many (#1910).

## What Changes

- The shared list has the star on every row, card and tile, and on its own panel for the open record, in every app, with nothing to set up.
- Its Sort menu offers Starred First. It goes with any sort, and is each person's own choice for each list.
- An app that lists the same records elsewhere, such as in its sidebar, follows that choice with `useStarredFirst`.
- A list whose groups have an order of their own, such as by day, says `fixedOrder` and offers no sort.

## Capabilities

### New Capabilities

### Modified Capabilities

- `starred-records`: the star is on every app's list, and the starred rows can come first.

## Impact

- The UI kit's shared list (`record-list/`) and `RecordStar`; one more key in the settings of a page's list, `starredFirst`.
- Not in this change: a pin that a whole team shares, and Starred First on the Admin's own Table lists.
