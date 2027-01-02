## Context

#1977 left one loader for both kinds of dataset. The owner agreed on 02-Jan-2027 that an app names a set of its datasets, whose loads are made out of sight and switched together, or none is.

```mermaid
flowchart LR
  A[Ask for any dataset of the set] --> R[Ask every run check once]
  R --> M1[Make and check the first] --> M2[Make and check the next]
  M2 -->|all pass| S[One transaction switches them all]
  M1 -->|refused| K[None switches, each says why]
  M2 -->|refused| K
```

## Decisions

### D1. A set is one load
Asking for any dataset of a set loads the set: one job, one lock, one email when it does not load. A dataset already at the run the others move to is not loaded again.
*Rejected:* a load per dataset that waits for the others before it switches (a dataset that never arrives leaves the rest waiting, and nothing says who switches them).

### D2. A dataset names its set; there is no separate list of sets
Each dataset says `"set": "<name>"` beside its other settings, and those of one app with the same name belong together.
*Rejected:* a list of sets in the app's declaration, each naming its datasets (two places to keep in step when a dataset is renamed or dropped).

### D3. A set has one time to load
Choosing when one dataset of a set loads chooses it for all. An app suggests the same time for each, and its installation is refused otherwise.
*Rejected:* a time per dataset (each would load the whole set again).
