## Why

Someone who may not reach a record could find out whether it exists: asking about one that is there was refused, and
asking about one that is not was answered "not found" (#1740). A record's id can itself say something, such as a store or
a client. A refusal under a Data Scope also named the store the record belongs to.

## What Changes

- Someone who may not reach a record gets the same refusal whether or not it is there, in every way of asking: opening,
  changing, deleting, submitting, its activity, tags, files and so on.
- A refusal under a Data Scope, or under the places of the org chart, is one neutral sentence that names no value.
- Someone who may reach every record of the Table is still told that a record is not there.

## Capabilities

### Modified Capabilities

- `permissions-and-roles`: a refusal does not tell whether the record exists, or what it holds.

## Impact

`apps/server/src/document.ts`, `permissions.ts`, `workflow.ts`. No change to the database or to any address.
