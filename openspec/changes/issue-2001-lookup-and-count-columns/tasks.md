## 1. Scenario tests

- [ ] 1.1 The six scenarios of the delta spec, bound in `apps/server/test/scenarios/tables-and-fields.test.ts`

## 2. Server

- [ ] 2.1 Refusal tests first: a Lookup and a Count as someone without the Table right, below the column's tier, outside the row rule, with the link column hidden, on a row opened through a share
- [ ] 2.2 The migration and the two column types: declared, checked when the Table is saved, no storage, ignored on a save
- [ ] 2.3 The list read works both out, and sorts and filters by them
- [ ] 2.4 The row read works both out
- [ ] 2.5 `featherbase validate` refuses one that names what is not there
- [ ] 2.6 The agent's `describe_table` shows both as read-only

## 3. Screen

- [ ] 3.1 The list and the form draw a Lookup as the column it shows, and a Count as a number, read-only
- [ ] 3.2 A made-up app in `test-apps/` with one of each; headless before and after screenshots of its list and form

## 4. Checked

- [ ] 4.1 Both typechecks, the touched test files, `pnpm check:scenarios`, `pnpm check:specs`
