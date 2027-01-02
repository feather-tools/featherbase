## Why

A client's site got new work in three fixed slots a day, by hand. More is merged now than the slots carry (#2035). The owner wants a site to deploy by itself when its `main` moves, always on the newest Featherbase that passes the apps' tests, with one deploy per merge.

## What Changes

- A merge into a client's `main` starts the shared job, as does a timer every morning and a person from the Actions page.
- The client's host deploys a branch that only the job moves. When the site already runs the newest version, the job moves it at once. When a newer version is published, the app change waits for the tests and goes out together with it.
- When the newer version fails the apps' tests, or has to wait for the owner, the app change goes out on the version the site has.
- **BREAKING** The owner's choice has three values, under a new name: every update waits, only one that can't be undone waits, or none waits (a site only for testing).
- After anything is sent out, the job waits for the host's word and tells the owner when the site did not take it.

## Capabilities

### New Capabilities

### Modified Capabilities

- `client-updates`: what is sent to a client's host, and when; which updates wait for the owner.

## Impact

- `tools/client-update.mjs` and `.github/workflows/client-update.yml`; `docs/DEPLOY.md`, "Keeping a client up to date".
- A client's workflow file changes: its triggers, and the inputs `ask`, `deploy-branch`, `branch`, `checks`. No client has switched the job on yet.
- Only the owner can set a host to deploy the deploy branch.
- Not in this change: a production site that follows a staging site on its own schedule with its own yes.
