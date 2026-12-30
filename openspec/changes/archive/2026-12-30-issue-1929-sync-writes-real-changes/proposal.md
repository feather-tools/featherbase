## Why

The sync wrote every account every day to move one date, so a real change was hard to see (#1929, the owner's rule of 30-Dec-2026).

## What Changes

- An account is written only when something about it changed. The column "Last listed" goes.

## Capabilities

### New Capabilities

### Modified Capabilities

- `motherduck-accounts`: when the sync writes an account.

## Impact

- Migration 0237 drops `last_listed_on`. History lines about it stay readable.
