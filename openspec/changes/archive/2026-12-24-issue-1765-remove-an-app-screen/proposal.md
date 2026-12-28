## Why

A switched-off app can be removed for good, but only by calling the server by hand. A System Manager needs to see what goes, and to confirm it, on a screen (#1765).

## What Changes

- On the Apps page, an installed app that is switched off offers **Remove App**, also when its code is no longer delivered.
- It opens a page of its own that shows what goes, what stays, what changes in Tables that stay, and anything in the way.
- The app's name is typed to confirm. If anything changed since the page was read, the page shows the new state and asks again.
- The Apps page keeps the chosen app in its address, so coming back lands on the same app.

## Capabilities

### New Capabilities

### Modified Capabilities

- `app-management`: a System Manager removes a switched-off app from the Apps page.

## Impact

- Admin only: the Apps page and one new page. The server's calls are used as they are.
