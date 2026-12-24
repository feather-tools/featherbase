## Why

The form for a new Person shows Enabled unticked, yet the person is saved as enabled (#1842). An administrator who leaves it alone thinks the account is off. The same holds for every tick box whose column starts as on.

## What Changes

- On a new record, a tick box nobody touched shows what will be saved. Unticking it saves it as off.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `core-forms`: what an untouched tick box of a new record shows.

## Impact

- **Web:** the record form, for a new record. What is saved for an untouched box does not change.
