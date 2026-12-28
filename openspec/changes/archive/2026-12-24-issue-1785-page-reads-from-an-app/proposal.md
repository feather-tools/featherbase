## Why

The guide for writing a page says a page can ask an installed app for data with `fb.read`. Every such call is refused with "Expected { payload }" (#1785), so no page can show what an app works out. Running an app's action with `fb.run` works, but gives back the answer still inside its envelope, `{ result }`, which the guide does not say.

## What Changes

- `fb.read` works as the guide shows.
- `fb.read` and `fb.run` give back what the app returned, as the SDK's `read` and `act` do on an app's own page. Today `fb.run` gives `{ result: … }`: a page that reads `.result` from it must drop that. No page in this repository does.
- The guide says in one line what the two return.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `runtime-pages`: what a page gets back when it asks an installed app.

## Impact

- **Web:** the two functions of `fb` in the page's frame.
- **Shared:** one line of the page guide, which agents read through `page_guide`.
- **Not touched:** the server's routes and answers, the SDK, and every app's own page.
