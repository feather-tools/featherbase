## Context

An upgrade is accepted only when the steps a site recorded are the exact start of the new version's steps. The three copies of Tickets share their first 29 steps and then differ, so no single list of steps fits every site.

```mermaid
flowchart LR
  S[29 shared steps, 0.2.29] --> P[Platform's own steps, 0.2.39]
  S --> A[First copy's steps, 0.3.7]
  S --> B[Second copy's steps, 0.3.8]
  P --> J[One Tickets app, 0.4.0]
  A --> J
  B --> J
```

## Decisions

### The app names the other steps, and nothing else is accepted

The app's manifest lists, for a version, the steps another copy took to reach it. A site whose recorded steps are the shared start followed by exactly those, and which holds that version, goes on from it. The Tables it holds are still compared with the ones the app says that version had, so a wrong claim is refused before anything changes. After the upgrade the site records the app's own steps.

- *Rejected: correct each site's record in its database by a migration.* The check before a release reads the record before any migration runs, so the release would stop first; and a record changed by hand is no longer evidence.
- *Rejected: remove the app and install it again.* It would lose the tickets or need a copy of them.
- *Rejected: accept any steps whose Tables match.* Steps can change rows as well as Tables, and nobody would have said that these do not.

### The platform's own steps stay the main line

The one app keeps every step this repository released, and both client copies are the "other steps".

- *Rejected: take a client's list as the main line.* It would drop a step released here and strand anyone who installed it.
