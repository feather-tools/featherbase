## Why

An app's data from a warehouse is kept in one of two ways, and each way has its own rules for when it loads, what is checked and what a System Manager can see (#1977). One kind loads only by the clock and shows nowhere; the other loads only by hand and is seen one table at a time.

## What Changes

- A System Manager sees every dataset of every app in one list: when it loads, its last good load, how many rows it holds, and whether the last try failed.
- A System Manager chooses when each dataset loads: by hand, every hour, every 4 hours, or daily at a set time.
- Both kinds can be loaded on request, checked for a new run first, and are refused when the warehouse's columns no longer fit.
- A load that fails keeps the last good data and tells the System Managers.
- Nothing changes on the day this arrives: each dataset keeps loading when it does today.

Both kinds stay. What becomes one is how they are fetched, checked, swapped in and tidied up.

## Capabilities

### New Capabilities

- `datasets`: see every dataset in one place, choose when each loads, and load one on request.

### Modified Capabilities

- `read-only-copies`: a copy may also load on a schedule a System Manager chooses; by hand stays the start.

## Impact

- `apps/server`: one loader (`dataset-loads.ts`) with two stores, one clock job in place of Refresh Datasets, one new platform Table with a migration.
- `apps/web`: the Dataset page's load controls and past loads, and a link from the bar above a read-only copy.
- Apps may name a starting schedule for a dataset; no app has to change.

Not in this change: test data from a CSV (#1409), editable copied Tables, and loading several datasets as one set, which is the next change, stacked on this one.
