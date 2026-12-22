## 1. Module

- [x] 1.1 Scenario test "A taken-over Site moves into the app's module" (red), then `module` is applied at a take-over

## 2. Waiting grants

- [x] 2.1 Scenario test "An app installs before the Tables its role reads" (red), then migration 0192 and `provisionGrants` sets a grant on an absent Table aside
- [x] 2.2 Scenario test "A waiting grant applies when its Table arrives" (red), then the pass after each install and upgrade

## 3. Existing role

- [x] 3.1 Scenario test "An existing role is used, not refused" (red), then the refusal goes and the preview lists `{ use }`

## 4. Close

- [x] 4.1 Full suite with coverage; both typechecks; `pnpm check:scenarios`, `pnpm check:specs`
- [x] 4.2 Archive the change
