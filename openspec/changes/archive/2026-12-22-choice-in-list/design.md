## Decisions

### D1. Every choice column, no setting

Owner, 22-Dec-2026: "Go with every choice column getting the dropdown if not boolean". Every choice column a list shows, other than the one that names the row, is changed in place wherever the person may change it. This follows #1623, which made every yes/no column a tick and dropped the per-column `tick_in_list` setting. A choice is picked on purpose from a list, so a slip is less likely than with a one-click tick, and each pick is in the row's history. Rejected: a column setting (`change_in_list`) in `featherbase.json` and the Table builder. It adds a setting and a migration for an exception nobody has asked for yet, and #1623 removed the same setting for ticks. If a column must not change from the list, the Table's rights or a Workflow already say so, and the cell follows them.

### D2. The UI kit's own menu, opened from the chip

The cell is a button, drawn as the value's chip with a chevron, that opens the UI kit's `ChoiceMenu`: the menu the shared list uses to change a choice (#1819). First built on a real `<select>` laid over the chip; `main` then gave every screen one dropdown and refuses a `<select>` of a screen's own (#1799), so the cell moved to the kit's menu before it landed (24-Dec-2026). The arrow keys move through the open menu and only a pick saves. A column that is not required offers None first, which clears it. The shared list's Undo line is not part of the Admin's list yet; a refused save goes back and says why, as a tick's does.

### D3. The tick's path, not a second one

The choice rides the yes/no tick's code: the same `writable` request, the same save with the row's version, the same notice. Only the value saved differs. Rejected: a separate hook for choices, which would repeat the version and refusal handling the tick already has.

```mermaid
flowchart LR
  L[List] -- "rows + writable: {status: [ids]}" --> S[(Server)]
  C[Choice cell] -- "PATCH status + updated_at" --> S
  S -- "saved row / refusal" --> C
  C -- refused --> N[Notice naming the row]
```
