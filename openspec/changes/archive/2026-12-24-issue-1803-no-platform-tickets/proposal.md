## Why

The platform repository ships its own Tickets app. The Tickets being built and used is a client's, in that client's own repository, so every change is made twice and the platform's copy falls behind (#1803). The owner decided on 24-Dec-2026 that the platform's copy goes.

## What Changes

- **BREAKING:** `example-apps/tickets` is removed, with its specs, its tests, its seed tool and `tickets.tgz` in the packed kit. Nothing else lived in `example-apps`; the tools still know the folder.
- The platform's image holds no app. A site's image holds the apps its site file names, as before.
- **Repairs**, a small made-up app in `test-apps/repairs`, takes the place of Tickets wherever a platform test or scenario only needed "an installed app". It is not offered to anyone as an app to install.
- The made-up client's site is `made_up_client/repairs-only`, so `pnpm dev` still starts something to click through.
- A site file still names an app kept in this repository as `platform:<path>`: the made-up site uses it.
- The platform's own uses of an installed app named `tickets` do not change: review tickets for MotherDuck accounts, a ticket for each master data difference, a comment turned into a ticket, and what removing an app does with them. Their tests use a stand-in of that name in `test-apps/fixtures`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-management`, `app-navigation`, `starred-records`, `questions-and-notes`, `running-an-instance`, `trusted-runtime-packages`: the same promises, told with Repairs.
- `trusted-runtime-packages` also gains four requirements that every app relies on and that so far were written only in the unfinished change for Tickets: protected rows, the caller's own name, an install that works without a restart, and linked instance Tables.

### Removed Capabilities

- `tickets-assignees`, `tickets-assignment-email`, `tickets-data-quality-rules`, `tickets-moving-a-ticket`, `tickets-raiser`, `tickets-sub-tickets`, `tickets-type-transitions`, `tickets-workspace`: they say what the Tickets app does, so they go with it. They are deleted outright, as Tasker's were (#1600).
- The open change `feather-tickets-stage-one` is withdrawn for the same reason.

## Impact

- **A client that names `platform:example-apps/tickets`** keeps it through its pinned platform version. Before it raises that version, its site file must name its own Tickets, or none, and its apps must stop using `tickets.tgz`.
- **An instance with Tickets installed** keeps its data. Nothing in the database changes.
- **Decision:** ADR 0035.
