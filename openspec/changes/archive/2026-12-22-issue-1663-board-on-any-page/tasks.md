## 1. The kit's board

- [x] 1.1 `Board` in the UI kit reads the Table's choices and rows through the page's platform client, groups the cards and counts each column, with a test on a fake client
- [x] 1.2 Only a card whose row the person may change can be dragged; a refused move stays put and shows the server's words
- [x] 1.3 A card is a `RecordLink`

## 2. The Admin

- [x] 2.1 `KanbanView` is a thin wrapper around the kit's `Board`; the Admin's board tests pass unchanged

## 3. Proof

- [x] 3.1 `test-apps/planner` and the scenarios on a package's page and in the Admin
- [x] 3.2 Independent headless verifier against the numbered checklist in #1663
