## Why

Act as is switched on only by an app that declares `viewAs`, and only Dash does. On an instance without Dash (BIsquared's `bisquared/internal`, with Assets and Tickets) nobody can act as anyone, not even a System Manager, who can already change everything. The owner asked for System Managers to be able to act as people there (#1611).

## What Changes

- A System Manager (or Administrator) may act as any other person on any instance, System Managers included, with no app declaring it. This is the default; an app's `viewAs` declaration stays the override for its own testers who are not System Managers.
- A System Manager always acts, never only views, even when they also hold an app's View as role.
- When the tester's grant comes from no app, the platform finds and describes people itself for the picker: by name or email, each shown with their email.
- Everything else is unchanged: the bar while acting, the Access Log rows, what acting can never change, the time limit, undo, and acting ends the moment the System Manager role is taken away.

## Capabilities

### New Capabilities

### Modified Capabilities

- `act-as`: System Managers act as others without an app.

## Impact

- Server: `apps/server/src/view-as.ts` (who may, and the platform's own people search and description).
- Web: the picker's hint words follow who describes people.
- No migration, no manifest change, no app version step.
