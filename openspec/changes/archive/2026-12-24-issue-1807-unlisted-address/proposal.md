## Why

A link on a site's second address, one its list does not name, loses the page after a Google or Microsoft sign-in, and asks for sign-in again the next time (#1807).

## What Changes

- A page opened on an address the list does not name moves to the site's listed Admin address, same page, before anyone signs in.
- Calls that are not pages, such as the API and MCP, still answer there.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `running-an-instance`: a page on an unlisted address.

## Impact

- **Server:** page requests only. No data, API or setting changes. Someone signed in with a password on an unlisted address signs in once more, on the listed one.
