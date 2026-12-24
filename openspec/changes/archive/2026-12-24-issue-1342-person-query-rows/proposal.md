## Why

An agent that asks for people without naming columns is refused: "Unknown selected field password_hash" (#1342). Featherbase never gives a credential column to anyone, yet it lists one among the columns a person may read, so the agent asks for it and is told it does not exist.

## What Changes

- A column Featherbase never gives out (a password hash, a token's hash, a key) is not among the columns a person is told they may read or fill in.
- An agent that asks what "Person" holds no longer hears of the password hash, and asking for people without naming columns answers.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agent-access`: what a Table holds, and finding rows.

## Impact

- **Server:** the Table layout reply (`:meta`) leaves credential columns out of `readable_columns` and `creatable_columns`. The refusals on reading, filtering and writing them are unchanged.
- **Not in this change:** `person.password_hash` itself goes with #1338.
