## Decisions

### D1. Every yes/no column is a tick (owner, 22-Dec-2026)

The owner's words: "use his work with round tick for every column with yes/no. so that square box is for the bulk edit." This replaces #1621's D1, under which a Table's maker marked the column. The list asks `writable` for every Check column it shows, except the leading one, which names the row.

### D2. Quick Filter starts closed and is remembered per person and Table (owner, 22-Dec-2026)

Siraj named it Quick Filter, replacing Click To Narrow and Narrow By. First the answer was "always starts closed". He corrected it once it was clear the choice is personal: "for a specific user yes ... personal pref per table is great ux." It is stored as `narrowOpen` in the person's settings for the Table, unset meaning closed, which flips the earlier `narrowHidden`. That earlier setting is no longer read. The label lives in one constant, `QUICK_FILTER` in `apps/web/src/lib/narrow.ts`.

### D3. Table Settings is a page, with one link to it in More (answers C and D)

Its actions keep the conditions they had in More, so no one gains or loses a power. The page is `/featherbase/admin/table/<Table>/settings`.

### D4. Settings is a page of four groups (answer D)

Each tool keeps the condition its sidebar link had. The Waiting For Access count follows the tool to the Settings entry.
