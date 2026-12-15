## 1. Order and history

- [ ] 1.1 Scenario test "A declared order and history apply on install" (red), then the three settings in the Table definition (create, update, validation of the sort column)
- [ ] 1.2 Scenario test "A new version changes the order" (red), then the `alterTable` upgrade step (replay both ways, apply, preview)
- [ ] 1.3 Scenario test "A taken-over Site takes the app's order" (red), then a take-over applies the three settings and still lists the difference

## 2. Optional links

- [ ] 2.1 Scenario test "An app installs without the app it links to" (red), then an optional link to an absent Table is created plain (install, `addTable`, `addColumn`)
- [ ] 2.2 Scenario test "The link appears with the other app" (red), then after each install and upgrade a plain optional link becomes a link; values naming no row keep it plain, logged, tried again

## 3. Close

- [ ] 3.1 Coverage at 100% on the changed files; both typechecks; `pnpm check:scenarios`, `pnpm check:specs`
- [ ] 3.2 Archive the change
