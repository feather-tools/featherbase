## 1. The pipeline owns what follows a commit

- [x] 1.1 Scenario tests: "An approval inside a larger action that fails", "An approval inside a larger action that is saved"; a guard: no file but the pipeline runs the `after_commit` hooks, beyond delete
- [x] 1.2 `saveRow` queues zone 3; `writeDoc`, `updateDoc`, the connected saves, Retire and the workflow action drop their own copies

## 2. Submit and cancel run the Table's checks

- [x] 2.1 Scenario tests: "A script refuses the submission", "An expense with an amount is submitted", "A script refuses the cancellation"; API tests: an app's hooks run on the step in order, a hook refuses a cancellation
- [x] 2.2 `setStatus` calls `changeStoredRow`; the guard's count for `document.ts` goes from 10 to 9

## 3. A rename runs the Table's checks

- [x] 3.1 Scenario tests: "A script refuses the new id", "A new id the script allows"; API test: an app's hooks see the row under its new id
- [x] 3.2 `renameDocImpl` stores the row through `changeStoredRow`; the guard's count for `document.ts` goes from 9 to 8

## 4. Checked

- [x] 4.1 Both typechecks, the touched test files, `pnpm check:scenarios`, `pnpm check:specs`, the full server suite on a fresh database
