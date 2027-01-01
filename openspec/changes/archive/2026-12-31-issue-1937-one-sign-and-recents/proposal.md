## Why

A record opened by clicking its row in a list was missing from Recently Opened and Cmd+K, which knew only clicked names (#1937). And each app drew its own sign for giving a record the whole page and going back.

## What Changes

- The shared list says which record a person opened: by a click, by its address or on the whole page. One it opened by itself is not listed.
- One button in the kit: arrows out for the whole page, arrows in for back.

## Capabilities

### New Capabilities

### Modified Capabilities

- `app-navigation`: which opened records are recent places.

## Impact

- Apps on the shared list have it with the next kit. Projects and Tickets put the kit's button in place of their own drawings.
