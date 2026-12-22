## Decisions

### D1. Every choice column, no setting

Owner, 22-Dec-2026: "Go with every choice column getting the dropdown if not boolean". Every choice column a list shows, other than the one that names the row, is changed in place wherever the person may change it. This follows #1623, which made every yes/no column a tick and dropped the per-column `tick_in_list` setting. A choice is picked on purpose from a list, so a slip is less likely than with a one-click tick, and each pick is in the row's history. Rejected: a column setting (`change_in_list`) in `featherbase.json` and the Table builder. It adds a setting and a migration for an exception nobody has asked for yet, and #1623 removed the same setting for ticks. If a column must not change from the list, the Table's rights or a Workflow already say so, and the cell follows them.

### D2. A real select from the look kit, opened by the arrow keys

The cell is the look kit's `Select`: a real `<select>`, so the keyboard, screen readers and a phone's own picker work as the platform gives them. On a closed select the arrow keys change the value without opening it, in Chromium on Windows; in the list that would save at every press. So an arrow key on the closed select opens its list (`showPicker`) instead, and only a pick saves. Rejected: a menu of buttons drawn by hand, which the look kit does not have and which would need its own keyboard and phone handling.

### D3. The tick's path, not a second one

The choice rides the yes/no tick's code: the same `writable` request, the same save with the row's version, the same notice. Only the value saved differs. Rejected: a separate hook for choices, which would repeat the version and refusal handling the tick already has.

```mermaid
flowchart LR
  L[List] -- "rows + writable: {status: [ids]}" --> S[(Server)]
  C[Choice cell] -- "PATCH status + updated_at" --> S
  S -- "saved row / refusal" --> C
  C -- refused --> N[Notice naming the row]
```
