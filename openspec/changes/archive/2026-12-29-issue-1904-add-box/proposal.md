## Why

The box at the top of a list that adds to it stands where a search usually does, and nothing says that typing there adds something. Once added, a row has to be looked for (#1904).

## What Changes

- One box for it, `AddBox`: it starts with a plus, and while somebody types a line under it says what Enter does. The next line searches for the same words, and the last opens a few more fields.
- An app says what is added, its further fields, and its own marks, such as # for a project and @ for a person.
- A list that only names its Table has the box by itself, for whoever may add a row, where the Table numbers its rows itself.
- What was just added is scrolled to, marked, and opened where the list opens its records beside it. This needs nothing of an app.

## Capabilities

### New Capabilities

### Modified Capabilities

- `shared-list`: add from the top of the list, and see what was added.

## Impact

- The UI kit: `AddBox`, and the shared list. A page that adds in its own way tells the list with `added(id)`; `endSearch()`, as Projects calls it now, means the same.
- Projects and Tickets keep their own boxes until they take `AddBox`, a change in their own repository.
