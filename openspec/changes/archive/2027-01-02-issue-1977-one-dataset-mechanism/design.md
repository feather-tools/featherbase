## Context

The owner agreed the shape on 02-Jan-2027 (issue #1977): both kinds stay, one mechanism, a timing per dataset, one Datasets list, nothing changed on day one.

```mermaid
flowchart LR
  C[Clock job] --> D{due?}
  D --> L
  P[A person asks] --> L[One load job per dataset]
  O[First open of a snapshot] --> L
  L --> R{new run?} --> S[shape check, stream] --> G{guards}
  G -->|pass| A[swap in, tidy up]
  G -->|refuse| K[keep last good, say why]
  S -.writes through.-> T[(typed partition)]
  S -.or.-> J[(JSON rows)]
```

## Decisions

### D1. One loader with two stores
The steps (lock, run check, shape check, stream, guards, swap, tidy, record) are written once. A store answers only what differs: open a load, write a chunk, count for the guards, make ready, drop.
*Rejected:* moving JSON rows into typed partitions underneath (that retires the JSON kind, which the owner ruled out); sharing only the clock and the tidy-up (the two loaders would go on drifting apart).

### D2. A dataset is a row of a platform Table
Installing or updating an app makes one row per dataset it declares. The row holds the site's schedule and the outcome of the last load, so the Admin's ordinary list and form show it. The row always says when the dataset loads, with a mark for whether a person here chose it, so an update can change a suggestion and never a choice. The run a dataset holds is kept on this row for both kinds, so it leaves `table_copy`.
*Rejected:* a screen over the manifests (hand-built, no list features); leaving an unchosen schedule empty and reading it from the declaration (the list could not show, filter or sort it).

### D3. One clock job that queues one load per due dataset
The clock job looks every 15 minutes, works out from each dataset's schedule and its last look whether it is due, and queues that dataset's own load job. A look that finds no new run leaves no record (#1978). Each load fails, retries and is told on its own.
*Rejected:* a Scheduled Job per dataset (each site's Jobs page fills with them, and the schedule is kept in two places); loading everything inside the clock job (one slow dataset holds up the rest, and one failure retries all of them).
