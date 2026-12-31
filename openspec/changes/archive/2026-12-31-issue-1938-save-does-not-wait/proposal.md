## Why

Saving a person in the Admin kept saying it was saving until the count of who is waiting for access had been worked out again. On a live site that took 17 seconds for a save that took 0.18 (#1938).

## What Changes

- Saving or deleting a person or a role assignment no longer waits for that count. It follows by itself, and one that fails never shows as a failed save.
- The count is worked out faster: requests are checked together, and each asks only about the app it is for. Who leaves the list, and when, stays the same.

## Capabilities

### New Capabilities

### Modified Capabilities

- `sign-in-and-accounts`: saving a person does not wait for the waiting list.

## Impact

- The Admin's form, and how the server settles access requests. The app switcher, the landing after sign-in and settling keep sharing one rule for who may open an app.
