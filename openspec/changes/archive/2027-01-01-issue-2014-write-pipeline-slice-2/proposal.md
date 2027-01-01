## Why

A Table's own checks (a script an administrator attached to it, an app's rules) are promised to run on every change to its rows, and what follows a change (an email a rule sends, a call to another system) is promised to follow every change that happened and none that did not. After the first slice (#1984) three things still went round: what follows a workflow action ran at once, even when the larger action it was a step of then failed; submitting and cancelling a row ran only their own hooks, so a script that refuses an expense with no amount could not refuse its submission; and a rename ran none of the Table's checks (#2014).

## What Changes

- What follows a change to a row waits for the whole action it is part of, and does not happen when that action fails. This already held for a save; it now holds for a workflow action too, because the pipeline runs it for every caller.
- Submitting and cancelling a row are saves like any other: the Table's checks run on them, and a refusal leaves the row at the stage it was in.
- A rename is a save like any other: the Table's checks see the row under its new id and may refuse it, and a refused rename leaves the row, its lines and every link to it as they were.
- **Unchanged**: who may submit, cancel or rename; the stages a row goes through; where a rename's links follow; deleting a row (left to #1966).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tables-and-fields`: submitting, cancelling and renaming a row run the Table's checks.
- `notifications-email-and-webhooks`: nothing is sent for a change that was undone with the action it was part of.

## Impact

- `apps/server/src/row-write.ts`, `document.ts`, `workflow.ts`, `assignment-rules.ts`, `action-transaction.ts`.
- The guard test's counts go down: `document.ts` from 10 statements to 8.
- A site whose script or app rule refuses a row on some condition will now see it refuse a submission, a cancellation or a rename of such a row. An app whose rule allows changes only through its own actions (Tickets, and the test app Reception) now refuses a rename of its rows from the generic screen.
