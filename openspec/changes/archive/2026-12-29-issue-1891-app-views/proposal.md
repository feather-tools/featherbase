## Why

An app can log that a person opened something, but not whether it finished loading or when they left. A long read, a view that never loaded and a tab closed at once all look the same (#1891).

## What Changes

- A page of any app says it opened a view, and when the view is ready. The platform keeps one record per opening: who, what, when it was opened, ready, last hidden, returned to and left, and how long it was on screen.
- A report opened in an outside engine carries the opening's id, the person and the report in its session name, so the engine's own usage history can be matched to the opening.

## Capabilities

### New Capabilities

- `app-views`: what is kept about each opening of a view in an app.

### Modified Capabilities

## Impact

- A new platform Table, App View (migration 0233), `POST /api/app_views`, `appClient(…).openView` in `@featherbase/sdk`, and the MotherDuck report engine. No app changes until it calls `openView`.
