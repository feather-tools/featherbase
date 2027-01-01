## 1. Scenario tests first

- [ ] 1.1 `apps/server/test/scenarios/request-log-query-counts.test.ts`: one bound test per scenario
- [ ] 1.2 `apps/server/test/query-count.test.ts`: what is counted, and for whom

## 2. Platform

- [ ] 2.1 `query-count.ts`: counts the queries the database client publishes, for the call in hand
- [ ] 2.2 The migration: two columns on the Request Log
- [ ] 2.3 The Request Log's middleware and a job's run record both numbers

## 3. Tests that cap a call

- [ ] 3.1 `atMostQueries` in the test fixtures; a failure lists the queries made
- [ ] 3.2 A list read, a row read, a row save and the people list held to today's numbers

## 4. Checked

- [ ] 4.1 On a running server: the numbers in the Request Log's list, headless
