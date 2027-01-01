## Why

Someone making an app, or the agent doing it for them, copies another app and learns by failing: an action missing from the app's declaration, a changed Table with no upgrade step, an import the platform does not offer. Each is checked somewhere, and nothing says which checks to run before the work is done (#1983).

## What Changes

- One command makes an app that works as it is, in the layout a client's repository has.
- One command each adds a Table, a column, a page, an action or a read to an app, with every line of its declaration, its upgrade step where the app is already in use, and a test.
- One command, `doctor`, runs what should pass before the work is done, and says for each finding what to do next. A program can read its answer.
- The platform's SDK carries a guide for agents, of the same version as the types the app is built against.

Not in this change: making a job, a validator or a site, and checking what a built server module offers without installing it.

## Capabilities

### New Capabilities

- `making-an-app`: making an app and its parts from the command line, and checking it before the work is done.

### Modified Capabilities

None.

## Impact

- The `featherbase` command, and the files behind it.
- `@featherbase/sdk` ships one more folder; the shared skills gain one.
- No database change, and nothing on a running site changes.
