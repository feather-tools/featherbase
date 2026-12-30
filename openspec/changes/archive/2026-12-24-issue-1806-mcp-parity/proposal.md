## Why

An agent connected to Featherbase could not correct a ticket's wording or assign it: it had to use its person's signed-in browser. An app's screen makes its changes through the app's own actions, and an agent had no way to find or run them. Retiring a row, commenting, assigning, tagging, following and sharing were missing in the same way. The owner (24-Dec-2026, #1806): "we want feature parity between MCP and what users can do on Chrome versus what is available on the API."

## What Changes

- An agent sees the apps its person can use, and what each one lets them do: its actions and its reads, with what each needs.
- An agent runs an app's action or read as its person. The app's own rules decide, and a refusal arrives in the app's words. A repeated call does not do the work twice.
- An agent retires a row and brings it back, and runs the other things a row's page offers (submit, cancel, rename and so on), not only delete it (#1805).
- An agent reads what surrounds a row (its history, comments, who it is assigned to, tags, files, who it is shared with) and comments on it, assigns it, tags it, follows it and shares it.
- An app can say, for each action and read, what it does, what it takes, and whether it destroys something. An app that says nothing is still listed, by name.
- Every way the API offers to do something has a recorded decision: the tool an agent reaches it by, or the reason it stays with the person at the screen. A check fails when a new one is added without that decision.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agent-access`: an app's actions and reads, a row's actions, what surrounds a row, and what stays with the person.
- `trusted-runtime-packages`: an app describes its actions and reads for whoever runs them.

## Impact

- The server's MCP tools, one new read on the API (what the caller may run in each app), and the app declaration.
- A made-up app, Reception, in `test-apps/`, for the tests. The platform's Tickets app is not changed: it is leaving this repository (#1803).
- A client's app benefits once it describes its actions; until then they are listed by name alone.
