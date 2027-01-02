## Why

An app that shows reports built elsewhere (a dashboard in a warehouse tool, embedded in a page) writes everything around them itself today: the page that opens one, what each reader may see in it, who has been given which report, and adding a new one. One client app carries about 4,300 lines for this, and none of it is about that client. An app should be declarations plus only the screens the platform cannot express, so this work belongs to the platform: the next app with reports then declares them and writes no code.

> Decided in the owner's absence (11-Dec-2026, by the manager session), for the owner to confirm or reverse: reports become a platform feature. The decisions in `design.md` are recommendations until he has read each one.

## What Changes

- **A reader's reach becomes a report's filters, in the platform.** The platform turns the places a reader covers into the filters a report reads, or a refusal when the report cannot show that reach. It is never wider than the reach. (Slice 1, built in this change's first PR.)
- **Reports are rows the platform lists and opens.** An app declares that it has reports and which scope keys narrow them; the platform offers each reader theirs and opens one. (Slice 2.)
- **One report page.** The page that shows a report, its choices (which place, which month) and a plain reason when it cannot open. (Slice 3.)
- **Giving reports.** To a person, a Featherbase role or a Business Role, singly or as a bundle of reports; who has what, and why. The platform answers for every receiver itself (design D7). Whether a job stays a receiver is open (design O1).
- **Adding a report.** Pick one from the engine, see what each person will see in it, add it. (Slice 5.)
- **Report engines.** What builds and serves a report sits behind a small interface. The first engine embeds MotherDuck Dives.

The slices are built in the order of `design.md` D8: filters, the engine, giving, the reads, the page and adding. Each slice is its own PR. The client app that has this code today is switched over and its code deleted per slice, with no change in what its readers see.

## Capabilities

### New Capabilities

- `embedded-reports`: reports built elsewhere, shown inside an app's page to each reader within their reach.

### Modified Capabilities

- None in slice 1. Later slices move the promises of `dash-reports` and `report-access` here as each is built, without changing them.

## Impact

- Platform server: a new module for reach-to-filters, handed to an app's reads through the read context; later, report reads, grants and engines.
- `packages/shared`: the read context's type gains `reports`.
- Shop Floor: the report page and the giving screens, in later slices.
- The client package that has this code today: it lives in its own repository since 22-Dec-2026, so it is switched over there after each slice lands here. Slices 1 and 2 were switched while it was still in this repository.
- No data moves in slices 1 and 2. Where grants are kept is open (design O2); report rows stay in the package's Table (design D2).
