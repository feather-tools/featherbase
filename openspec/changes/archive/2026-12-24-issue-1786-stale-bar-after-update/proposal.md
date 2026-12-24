## Why

After the platform is updated, a browser can lose the bar and the sidebar in every app (#1786). It keeps the earlier version's bar, whose other files are gone, and nothing says so.

## What Changes

- The Admin's page and the bar's script are checked with the server each time they load. When nothing changed, the answer is short and the browser uses its own copy.
- An app's page names the bar's exact version, so a copy kept from an earlier version, even one kept before this change, is never used.
- Files whose name carries their version are kept for good.
- A missing version of a file is not found, where it used to answer with a page.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `running-an-instance`: what a browser keeps when the platform is updated.

## Impact

- **server:** how the built web app is served, and the bar's address in an app's page. No data or app interface changes.
