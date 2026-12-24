## Why

After someone writes a long description, the record's history repeats all of it right under the description itself (#1781). The history becomes hard to scan.

## What Changes

- In Comments And History, a long value in a change shows its first two lines, then "Show more", which opens the rest; "Show less" folds it.
- Where the old and the new value are both long, each folds on its own, so the new one can be seen without opening the old.
- A short value reads in the sentence, as before.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `comments-and-history`: reading a change in words.

## Impact

- **ui-kit:** how a change's value is drawn, so every app and the Admin get it. No data, address or app interface changes.
