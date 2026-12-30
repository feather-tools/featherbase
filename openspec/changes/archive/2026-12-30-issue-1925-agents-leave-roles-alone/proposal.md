## Why

Roles and grants are rows, so a System Manager's assistant could change them with the ordinary row tools, and words hidden in something it reads could make it (#1925).

## What Changes

- A change over MCP to who holds which role, what a role may do, how people sign in, or a script that runs as the system is refused, whoever's assistant it is.
- Reading them is as before.

## Capabilities

### New Capabilities

### Modified Capabilities

- `agent-access`: an agent cannot change who may do what.

## Impact

- `security-tables.ts`, the one gate every write passes. An instance whose assistant sets up roles does that on the screen from now on.
