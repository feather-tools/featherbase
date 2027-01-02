## 1. One loader

- [ ] 1.1 Scenario tests: the price notes are loaded now; a column is renamed in the warehouse
- [ ] 1.2 The loader with its two stores; both kinds' existing tests pass unchanged in what they expect
- [ ] 1.3 One load job, and one request to load or check, for both kinds

## 2. The Dataset Table and its schedule

- [ ] 2.1 Scenario tests: the list; someone not a System Manager; the app is updated; an update drops the price notes
- [ ] 2.2 Migration and the rows kept in step with what installed apps declare
- [ ] 2.3 The schedule's rules, and an app's suggested schedule in its declaration

## 3. The clock

- [ ] 3.1 Scenario tests: every hour; an hour with no new run; the first open of the price notes
- [ ] 3.2 The clock job replaces Refresh Datasets; one tidy-up for both kinds

## 4. On screen

- [ ] 4.1 The Dataset page: load controls, why the last try failed, past loads, the note on full reloads
- [ ] 4.2 The bar above a copy says when it loads and links to its dataset

## 5. Verify

- [ ] 5.1 An independent verifier against the issue's checklist and mockup, headless at 1280
- [ ] 5.2 Gates and an independent code review of the loader
