## Why

Each dataset switches to its new run on its own. An app that reads several datasets of one run can show one from the new run beside another from the old one, for as long as the rest take to load or for as long as it takes to fix one that was refused (#2031).

## What Changes

- An app can name datasets that belong together.
- Datasets that belong together are loaded together, out of sight, and switch to the new run at the same moment.
- If one of them is refused or fails, all of them keep the last good run, and each one's page says which one stopped it and why.
- They load at one time: choosing when one of them loads chooses it for all.

The cost, agreed by the owner: one bad dataset holds back the good ones beside it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `datasets`: datasets that belong together switch to a new run together, or not at all.

## Impact

- `apps/server`: the one loader loads a set in one pass; the `dataset` Table gains the set's name.
- `apps/web`: a dataset's page names, as links, the datasets it switches with.
- No app has to change: a dataset in no set loads as before.
