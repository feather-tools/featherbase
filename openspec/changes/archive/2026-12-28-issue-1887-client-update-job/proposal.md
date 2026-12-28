## Why

A client's site runs one fixed Featherbase version, and somebody has to move it by hand. So sites fall days behind and then take thirty changes at once, some of which can't be undone (#1887). A site should stay current by itself, and its owner should be asked only when it matters.

## What Changes

- One shared job, kept here, tries the newest version on a client's apps every night or as often as the client says, without touching the live site.
- An update whose tests pass and that can be undone may go live by itself, if the client's owner has chosen that.
- Any other update waits. The owner gets one message in plain words: why it waits, what can't be undone, what is new, and a Merge button.
- An update whose tests fail is never offered. The message says what failed.
- Every new database change says what it changes and whether it can be undone, and is refused if it doesn't.

## Capabilities

### New Capabilities

- `client-updates`: keep a client's site on a current Featherbase version.

### Modified Capabilities

## Impact

- A client's repository holds one small workflow file. Nothing of the job is copied into it.
- The nine database changes since BIsquared's version of 24-Dec-2026 now say whether they can be undone. Older ones say nothing, and count as "can't be undone".
- Not in this change: switching it on for any client, and taking only a version another site has already run for some days (design.md says how that fits).
