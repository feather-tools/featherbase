## Decisions

### D1. The maker marks the column, instead of every yes/no column being tickable

`tick_in_list` is a setting on the column, off by default. Only the maker knows whether a yes/no is a routine step ("Done") or a switch with consequences ("Enabled"), where a slip would save at once. Rejected: making every yes/no column the person may change tickable.

### D2. The list's answer says which cells may be changed

A list request may name columns in `writable`; the answer then carries `writable: { <column>: [row ids] }`. Rights differ by row (own rows only, data scopes, a shared row, a submitted row) and by column together with row (a grant may reach a column only on one's own rows), so neither one answer for the Table nor a list of rows is enough. The row check is the one `:capabilities` runs, moved into one function that both call. Nothing extra is worked out unless asked. Rejected: one `:capabilities` request per row, 20 more requests a page, and silent about columns.

### D3. A tick saves against the version on screen

The list loads each row's `updated_at` with a marked column and sends it with the save, then keeps the new one from the answer. Rejected: fetching the newest version just before saving, as the board does when a card moves, which almost never notices that someone else changed the row first. A connected Table with no modified column has no version, and saves as its form does: the last write wins.
