## Why

A project called Help, Theme or Notifications has no row in the sidebar, and the search bar does not find it (#1830). The rule that keeps an app from naming its own rows after the platform's pieces was also applied to rows that carry names people chose.

## What Changes

- A row an app gives while it runs shows whatever its name, in the sidebar and in the command bar.
- A row an app declares in its manifest is still refused when it is named after one of the platform's pieces.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-navigation`: an app's sidebar rows.

## Impact

- **Web:** the app sidebar and the command bar check only a running app's addresses, no longer its words. The manifest check is unchanged.
