## Why

A notice in the bell can say something personal: that time off was refused, or what someone was asked. Anyone holding
System Manager can read everybody's, in the Notification Log. The words an app's job sends are also copied into the
Activity Log (#1669, step 1). The bell is about to open a list, for everyone, so this closes first.

## What Changes

- A notice is there only for the person it is for, whatever roles anyone else holds, the Administrator included. This
  holds for the Notification Log's list, its counts, a notice opened by its id, exports, access tokens, assistants and
  live updates.
- The database's own rule for direct readers of the Table says the same.
- The Activity Log still says that an app's job told someone, and no longer what.
- View As is unchanged: a tester sees what the person sees, read-only, and each View As is recorded (owner, 28-Dec-2026).

## Capabilities

### Modified Capabilities

- `notifications-email-and-webhooks`: a notice is read only by the person it is for.

## Impact

`apps/server/src/mandatory-access.ts`, `app-jobs.ts`, one migration that replaces a database rule and changes no row.
Activity Log entries written before this keep their words.
