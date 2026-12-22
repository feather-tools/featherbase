## Why

Two of the owner's Master Data decisions (15-Dec-2026) still have nothing behind them (#1589). A Table an app takes over stays in whatever module it was in. And an app can't give its own role read access to another app's Tables: install refuses a grant on a Table that isn't there yet, and an upgrade refuses a role the instance already has.

## What Changes

- **A take-over moves the Table into the app's module**, like the list order and history (#1587): the app's value applies and the difference is listed.
- **A grant waits for its Table.** A grant on a Table not on the instance is set aside, not refused. After every install and upgrade, each waiting grant whose Table now exists is applied. The activity log says what waits and what was applied.
- **An upgrade uses a role that already exists.** A role the new version declares that the instance already has is used as it is, not refused. The preview says so, and uninstall leaves it, as install already does.

## Capabilities

### New Capabilities

### Modified Capabilities

- `trusted-runtime-packages`: a take-over applies the app's module; a grant waits for its Table; an upgrade uses an existing role.

## Impact

- Server: `table-adoption.ts` (module applied), `apps.ts` (`provisionGrants` sets aside a grant on an absent Table) and `applyWaitingGrants` beside it (applies them after each install and upgrade), `runtime-packages.ts` (the existing-role refusal goes; the preview lists `{ use: role }`).
- Migration `0192_waiting_grants.sql`: `installed_app.waiting_grants`, the grants set aside.
