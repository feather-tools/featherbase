## 1. An app's actions and reads

- [x] 1.1 The made-up app Reception in `test-apps/`, and tests: what Reception offers, an app the user cannot use, raise and correct, a plain change refused, assign as a handler and not, an old version, a repeated call, Reception's open requests, an undescribed action
- [x] 1.2 The declaration takes `description`, `input` and `destructive`; a read marked destructive is refused
- [x] 1.3 The API answers what the caller may run in each app
- [x] 1.4 The tools: list an app's actions, run an action, run a read

## 2. A row's actions

- [x] 2.1 Tests: retire and bring back, retiring without the right
- [x] 2.2 The tools: list a Table's actions, run one; `delete_row` names retiring as the way back

## 3. What surrounds a row

- [x] 3.1 Tests: read comments and who has it; comment and assign; tag and share; a row the user cannot open
- [x] 3.2 The tools: read what surrounds a row, comment, assign, tag, follow, share
- [x] 3.3 A share made through an agent is marked in history

## 4. Nothing left out by accident

- [x] 4.1 A test that fails on an API route with no decision, a stale decision, or a tool that is not there
- [x] 4.2 The reach list: every route's tool, or the reason it stays with the person
- [x] 4.3 The tools' labels (reading only, altering), and the list of tools in `docs/GETTING-STARTED.md`

## 5. Checked

- [x] 5.1 Against a running server with an MCP client: raise, assign, correct, comment, retire and bring back; once as someone without the right
- [x] 5.2 Typechecks, the touched test files, `pnpm check:scenarios`, `pnpm check:specs`
- [x] 5.4 With a real client's Tickets app, over MCP alone: raise, comment, assign, start, hold, resolve, reopen, and refused where the person is; a real assistant given only the descriptions does the same
- [x] 5.5 A Table names the app that changes its rows; the server and the row tools point there; the comment tool says how to name someone
- [ ] 5.3 Archive this change once the owner has read the pull request: the specs change what an agent may do
