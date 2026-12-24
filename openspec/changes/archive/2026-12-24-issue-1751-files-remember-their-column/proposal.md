## Why

A file column can be restricted, so that some people who read the record don't see it. The restriction covers the file only while the column holds it. Once the file is replaced, the column cleared, its sub-table line deleted, or the form left unsaved, the old file stays on the record and everyone who may read the record sees it in the list and can open it (#1751, #1704). And someone handed a file's address can open it even while the restricted column holds it.

Separately, a file in the list opens with the browser's sign-in, which can be another account than the page's (#1704).

## What Changes

- A file remembers the column it was put in. Whoever may not read that column neither sees the file in the record's list or among all files, nor opens it by its address, whether or not the column still holds it.
- Someone who may read the column can move the file to an open one, and it is then open. Someone who may not can't open it by naming it elsewhere.
- A file stored before this change is remembered at the record's next save; until then its column covers it while it holds it. One that had already left its column stays as open as it is today: nothing says where it was.
- A file in a record's list opens as the account the page is using. A web page or an SVG is still saved, never run.

## Capabilities

### Modified Capabilities

- `files-and-sharing`: a restricted column covers a file after it has left the column; a file opens as the page's account.

## Impact

One new column on the platform's own file storage, filled as records are saved. The server's file routes, the list of files, and the UI kit's Files and file field.
