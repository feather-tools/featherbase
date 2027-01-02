## Why

Linking MotherDuck logins to people has a list of its own, with its own tabs, cards and way back after a slip. Whoever knows the platform's shared list has to learn it anew, and can decide only one login at a time (#2021).

## What Changes

- The screen is the shared list: search, sort, groups, table or cards, stars, and the open login beside the list or on the whole page.
- Several logins can be ticked and decided at once: not linked, with one reason, or each linked to its best match where nothing speaks against any of them.
- Undo takes back what was just decided, for one login or several, unless somebody changed it since.
- The changes to explain are a second list, with those already explained. What somebody entered on a change is there when it is opened, and stays (#1953).
- After a login is decided the next one to review opens, and what is picked or written on a login waits there until it is saved or cancelled.

## Capabilities

### New Capabilities

### Modified Capabilities

- `motherduck-accounts`: decide several logins at once, undo a decision, and explain changes from a list of them.

## Impact

- The decision call takes `undo`, and answers with what an Undo needs. Every login of several is decided by that same call, with the same rules.
- The list's call also answers the explained changes, and a short form of each check.
- Who may open the screen and call the server does not change. No migration.
