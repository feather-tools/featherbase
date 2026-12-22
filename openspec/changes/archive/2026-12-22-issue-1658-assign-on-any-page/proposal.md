## Why

Only the Admin can assign a record to someone (#1658, part of #1653). A package's own page can't show who a record is assigned to, or assign it. Even in the Admin, a person who can open the record sees who it is assigned to only when a role also lets them read everyone's to-do list.

## What Changes

- The Admin's "Assigned to" part becomes a UI kit component. Any package puts it on its page and declares nothing; the Admin shows the same part on the same data, and it looks and works as it does today.
- Everyone who can open a record sees who it is assigned to, by name (agreed by Siraj, 22-Dec-2026). The server decides who can open the record.
- Who may assign is unchanged: someone who can open the record and whose role lets them add to-dos. The person assigned is told as today.

## Capabilities

### New Capabilities

### Modified Capabilities

- `assignments-tags-and-rules`: everyone who can open a row sees who it is assigned to; a row can be assigned on any package's page.

## Impact

- UI kit: `Assignments.tsx`, in the public list.
- Admin: `components/Assignments.tsx` becomes a thin wrapper. FormView is unchanged.
- Server: one new read, in a route file of its own. The rule for assigning is unchanged; the notification now names the assigner instead of showing their id. No migration.
