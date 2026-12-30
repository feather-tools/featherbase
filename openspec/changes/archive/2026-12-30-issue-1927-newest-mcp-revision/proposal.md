## Why

Assistants reach Featherbase over revision 2025-11-25 of the Model Context Protocol, and Claude Code already asks for 2026-07-28. An assistant is told that every site is version "1.0.0", so nobody can ask whether a site is up to date (#1927).

## What Changes

- `/mcp` answers revision 2026-07-28 as well as those before it.
- The list of tools says how long it may be kept, so that an update's new tools are found without connecting again, by an app that heeds it.
- An assistant is told the platform's real version, and `about_this_site` answers it.

## Capabilities

### New Capabilities

### Modified Capabilities

- `agent-access`: the revisions an agent may speak, and the version it is told.

## Impact

- The MCP SDK moves from version 1 to version 2 (`@modelcontextprotocol/server`). The published image carries `FEATHERBASE_VERSION`.
- Not here: the protocol's extensions (Skills, Tasks, Events, MCP Apps), a stream that tells of changes, and the issuer in the sign-in's answer, which is optional and would fail a site reached by two addresses.
