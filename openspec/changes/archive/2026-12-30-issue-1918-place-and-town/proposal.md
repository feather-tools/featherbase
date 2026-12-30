## Why

"Staff at Lakeside" tells nothing to somebody who doesn't know the stores, and staff call a store by its short code (#1918).

## What Changes

- The line a person reads by says the place's short code and town: "Staff at Lakeside (LKS), Kochi".
- The staff app names the two columns of the place's record that hold them (`code_column`, `town_column` on a job's `site`). Featherbase reads them there, as it reads the place's name: never the app's own words.
- In a narrow space the town goes first.

## Capabilities

### New Capabilities

### Modified Capabilities

- `person-line`: a place is said with its code and town.

## Impact

- `person-label.ts`, `person-labels.ts`, `person-standing.ts`, `record-titles.ts`, the kit's `PersonLabel`.
- An app that names no columns reads as before. An instance sees it once its staff app names them.
