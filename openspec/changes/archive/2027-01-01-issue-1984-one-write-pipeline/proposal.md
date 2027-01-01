## Why

A Table's own checks (a script an administrator attached to it, an app's rules) are promised to run on every change to its rows. Two changes went round them: a workflow action, and the person an assignment rule writes into a row. So a script that refuses a claim with no amount could not refuse its approval, and an app's rule never heard that a ticket had been given its agent (#1984, from the owner's review of 15-Nov-2026).

## What Changes

- A workflow action is a save like any other: the Table's checks run on it, and a refusal leaves the row in the state it was in.
- The person an assignment rule records in a row is written as a save: the Table's checks run on it. A check that refuses it leaves the field empty; the row is still assigned.
- **Unchanged**: who may take a workflow action, what an assignment rule picks, and every other save. The order in which a save's steps run is now written in one place in the code, in three zones (before the save, after the save in the same transaction, after the commit); it is the order the code already followed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workflow-and-approvals`: a workflow action runs the Table's checks.
- `assignments-tags-and-rules`: the person a rule records in a row is written as a save.

## Impact

- `apps/server/src/row-write.ts` (new), `document.ts`, `workflow.ts`, `assignment-rules.ts`.
- A guard test counts the statements that still write a row outside the pipeline; the count may only go down.
- A site whose script refuses a row on some condition will now see that script refuse a workflow action on such a row. That is the promise kept, and worth saying to whoever wrote the script.
