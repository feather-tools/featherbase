## Why

On an app's page, a person who may read a record but can't use the Admin still got a link to it. The link led to "Your apps … ask your administrator", not to the record. Issue #1703.

## What Changes

- A record on an app's page opens on the app's own page for it. Without one it opens in the Admin, only for someone who can use the Admin; for anyone else its name is plain text. This is the rule starred records already follow.
- The way beside a chosen row in the platform's picker follows the same rule.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-navigation`: where a record shown on an app's page opens.
- `core-forms`: the way to the row chosen in a picker on an app's page.

## Impact

- The UI kit's record links and pickers, on every app's page. The Admin is unchanged.
