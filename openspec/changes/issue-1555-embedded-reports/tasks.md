## 1. Slice 1: a reader's reach becomes a report's filters

- [x] 1.1 Scenario tests for `embedded-reports`, bound, with made-up branches and product lines
- [x] 1.2 The mapping in `shared`: four shapes, refusals, prefix shortening
- [x] 1.3 The read context hands each read `reports`, bound to the reader's places
- [x] 1.4 Dash's reads use it; `dive-filters.ts` keeps only the row's words; a version step, code only
- [x] 1.5 Dash's unit tests and platform tests pass with what they expect unchanged

## 2. Slice 2: the report engine

- [x] 2.1 Scenario tests: a report opens through its engine; a failure never shows a secret; no answer in time
- [x] 2.2 The engine interface and the Dive engine in `shared`; `reports.open` on the read's helper, with the read's secrets bound
- [x] 2.3 Dash's `openDive` uses it; its MotherDuck call, time limit and secret blanking are deleted; a version step, code only

## 3. Slice 3: giving reports

- [x] 3.1 The owner decides where Business Roles go: the platform (22-Dec-2026, ADR 0030)
- [ ] 3.2 The owner answers O1, O2 and O3 in `design.md`
- [ ] 3.3 Scenario tests, bound: give to a person, to a Featherbase role, through a bundle; already given; an unclear grant gives nothing; read fresh
- [ ] 3.4 The grant rule in `shared`, with no receiver a package answers for (brought from the draft in PRs #1584 to #1586)
- [ ] 3.5 Where grants are kept, as O2 is answered; who has what and why
- [ ] 3.6 Giving to a Business Role, when Business Roles are in the platform (O3)

## 4. Slice 4: report rows and the reads that list and open them

- [ ] 4.1 The manifest declares a package's reports: its Table, the column map, the two scope keys, the engine (D2, D3)
- [ ] 4.2 The platform's reads: a reader's reports, the choices one takes, open one, with the Access Log row

## 5. Slice 5: the report page, then adding a report

- [ ] 5.1 UI route: mockups with the look kit, a numbered checklist in the issue
- [ ] 5.2 The page in the UI kit: the report, its choices, a plain reason when it cannot open, one retry of a slow report
- [ ] 5.3 The engine's other two verbs; pick a report from the engine, see what each person will see, add it

## 6. Ship

- [ ] 6.1 `dash-reports` and `report-access` promises moved into `embedded-reports`, unchanged
- [ ] 6.2 Sync and archive the change

## Not in this repository

The client package that has this code today lives in its own repository since 22-Dec-2026. Switching it to each slice and deleting its own report code (its grant rules, its report reads, its page, its giving screens and Add a Dive) is work there, after each slice lands here.
