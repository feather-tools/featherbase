## 1. Tests first

- [ ] 1.1 One bound scenario test per new scenario in `permissions-and-roles` and `access-explanation`
- [ ] 1.2 `named-people.test.ts`: every read and write path beside the list (counts, groups, totals, search, export, report, linked rows, titles, history, comments, files, sub-tables, live updates, agents, View as, `:capabilities`, bulk edit and delete, import)
- [ ] 1.3 A made-up app from a definition file only (`test-apps/fixtures/errands-v1`): install, upgrade that adds or renames the column, refusals

## 2. Server

- [ ] 2.1 `own-rows.ts`: the one definition, on a row and in SQL
- [ ] 2.2 Permission's `person_columns` (migration 0192) and its checks
- [ ] 2.3 Grants carry their people; the row checks take the stored row
- [ ] 2.4 Lists, history, line items, titles and imports use the shared rule
- [ ] 2.5 Live updates for grants that name people
- [ ] 2.6 The manifest key, checked as the app's files load and at install
- [ ] 2.7 The grant's words: deploy log, validate, access explanation

## 3. Web

- [ ] 3.1 The access page, access tokens and the app's permission list say which columns count

## 4. Verify

- [ ] 4.1 A definition-file app on a running server, over HTTP and in a headless browser, as creator, person named, another member and Administrator
