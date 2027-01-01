## 1. The right

- [x] 1.1 Migration: the Permission operation `merge`, for Person only; it opens no Admin by itself

## 2. The merge, on the server

- [x] 2.1 Scenario tests for `merging-people` (server), failing
- [x] 2.2 `person-merge.ts`: what moves (the registry walk and `MERGE_FATE`), twins left, the clash rules for sign-ins, the person fields, the recorded merge
- [x] 2.3 Guards and the right, re-checked under the lock on both records
- [x] 2.4 Undo: what still stands goes back, the rest is counted; refused after a later merge
- [x] 2.5 Both records' Activity say it; the row actions `merge_preview`, `merge_into`, `undo_merge`, `merges`
- [x] 2.6 A test that every person id the registry declares has a fate in the merge

## 3. The screen

- [x] 3.1 Scenario test for the dialog (web), failing
- [x] 3.2 Merge Into… among the Person page's record actions; both records side by side; the suggestion; what the closed page says, with Undo

## 4. Check

- [x] 4.1 Both typechecks, the guards, the server and web suites that touch people, the tours and e2e that open the Person page
- [x] 4.2 An independent review for security, permissions and data loss
