## Why

What an app's action changes sent no live message, so another person's open list, Starred page or sidebar stayed as it was until they reloaded (#1689). Naming the changed record in the message would tell its id to people who may read only some of the Table's records.

## What Changes

- Once an app's action (or background job) has saved, the pages watching a Table it changed are told that the Table changed, without saying which record. They read again, each with its person's own rights.
- The sidebar's stars are read again on such a message.

## Capabilities

### Modified Capabilities

- `live-updates`: a change made by an app's action reaches open pages.

## Impact

`apps/server/src/realtime.ts`, `runtime-actions.ts`, `change-proposals.ts`, `app-jobs.ts`; `apps/web/src/components/SidebarStarred.tsx`.
