## 1. A workflow action runs the Table's checks

- [ ] 1.1 Scenario tests: "A script refuses the approval", "A claim with an amount is approved"; API tests: an app's hooks run on the action, after-commit work follows it
- [ ] 1.2 `changeStoredRow` in the pipeline; `applyWorkflowAction` calls it; the guard's count for `workflow.ts` goes to 0

## 2. A rule's stamp runs the Table's checks

- [ ] 2.1 Scenario test: "A script refuses the person the rule picked"; API test: an app's hooks see the stamp
- [ ] 2.2 `evaluateAssignmentRules` calls `changeStoredRow`; the guard's count for `assignment-rules.ts` goes to 0

## 3. Checked

- [ ] 3.1 Both typechecks, the touched test files, `pnpm check:scenarios`, `pnpm check:specs`, the full server suite on a fresh database
