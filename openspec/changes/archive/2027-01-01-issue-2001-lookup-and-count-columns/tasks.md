## 1. Scenario tests

- [x] 1.1 The six scenarios of the delta spec, bound in `apps/server/test/scenarios/lookup-count-columns.test.ts`

## 2. Server

- [x] 2.1 Refusal tests first: a Lookup and a Count as someone without the Table right, below the column's tier, outside the row rule, with the link column hidden, on a row opened through a share
- [x] 2.2 The migration and the two column types: declared, checked when the Table is saved, no storage, ignored on a save
- [x] 2.3 The list read works both out, and sorts and filters by them
- [x] 2.4 The row read works both out
- [x] 2.5 `featherbase validate` refuses one that names what is not there
- [x] 2.6 The agent's `describe_table` shows both as read-only
- [x] 2.7 Both follow a rename of a column or Table they name

## 3. Screen

- [x] 3.1 The list and the form draw a Lookup as the column it shows, and a Count as a number, read-only
- [x] 3.2 A made-up app in `test-apps/` with one of each; headless screenshots of its list and form (there is no before: without this change the app's Tables are refused)

## 4. Checked

- [x] 4.1 Both typechecks, the touched test files, `pnpm check:scenarios`, `pnpm check:specs`
