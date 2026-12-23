## Why

An app that was renamed or dropped can't be removed from a site. Removing it is refused, deleting its Tables is refused while it is off, and switching it on is refused once its code is gone. The only way left is to edit the database by hand (#1765).

## What Changes

- A System Manager can remove an app that is switched off, whether or not its code is still delivered.
- A preview comes first and changes nothing. It says what goes, what stays and what stands in the way.
- Removing is confirmed by typing the app's name, against that exact preview. It happens completely or not at all.
- Only what the app created goes. What it took over, and what another app also uses, stays.
- Not in this change: a screen for it. #1765 stays open for that.

## Capabilities

### New Capabilities

### Modified Capabilities

- `trusted-runtime-packages`: the promise that an app can't be removed is replaced by how it is removed.

## Impact

- Server: two new calls, one for the preview and one for the removal.
- Each installation now records which Tables the app took over. A migration fills it in for apps installed before.
