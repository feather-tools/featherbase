## Why

The Request Log says how long each call took, not how much of that was the database, or how many times the call asked it. A screen that asks once per person in a list looks like any other slow call (#1298: 14 to 17 seconds), and no test fails when a call grows from 5 questions to 500 (#1997).

## What Changes

- Every Request Log record of a call, and of a job's run, says **how many queries** it made and **how long it waited for the database**.
- The Request Log's list shows both, so an administrator sorts by them to find the heavy calls.
- A test can say "this call makes at most N queries". A list read, a row read, a row save and the people list are held to today's numbers.
- **Unchanged**: no query changes, and nothing is refused or slowed because of its count.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `request-log` (added by #1468's change, still open): a record says what the call cost the database.

## Impact

- A migration adds two columns to the Request Log. Records written before it, and clicks, leave them empty.
