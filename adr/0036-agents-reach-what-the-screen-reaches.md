# ADR 0036: An agent reaches what the screen reaches, through generic tools, and every API route is decided

**Status:** Accepted · **Date:** 2026-12-24 · **Issue:** [#1806](https://github.com/feather-tools/featherbase/issues/1806) · **Change:** `openspec/changes/archive/2026-12-24-issue-1806-mcp-parity`

## Context and Problem Statement

[ADR 0021](0021-agents-reach-featherbase-through-the-http-api-over-mcp.md) gave agents generic tools for rows, served by the HTTP API. The screens then gained things the tools did not: an app's own actions, retiring a row, comments, assigning, sharing. An agent had to fall back on its person's browser, and nothing showed the gap growing.

## Considered Options

- A tool per app action and per row action, generated from declarations.
- A few generic tools that take the app, the action or the Table as an argument, with the app describing each action in its declaration.
- No new tools: agents call the HTTP API themselves with the token.

## Decision Outcome

Chosen: **generic tools, and a decision for every API route.** An agent finds what it may run with a list tool and runs it with one tool per kind (an app's action, an app's read, a row or Table action). An app says what each action does, takes and destroys in its declaration; the platform passes that on and the app's handler still decides. An agent that starts from a Table is told which app changes its rows, and the server says so when the agent connects: without that, a real assistant used the generic tool, was refused and gave up. Every `/api` route is named in one list, with the tool that reaches it or the reason it stays with the person, and a test fails when a route has no entry. Signing in, credentials, acting as someone else and installing apps stay with the person. Roles, grants and sign-in methods get no tool, and a change to their rows is refused to an agent, whoever it acts for (30-Dec-2026, #1925: before that a System Manager's agent could change them as rows, so words hidden in a file it read could have become a grant).

### Consequences

- Good: a new action in any app is reachable by agents the day it is installed, with no platform change.
- Good: a new API route cannot be added without someone deciding how agents reach it.
- Bad: one tool runs both harmless and destructive actions, so its label is the cautious one, and a client that asks before every such call asks often.
- Bad: an action is only as usable as its app's description; the platform does not check a payload before the app does.
