# Showing the data: tags, as an example

What a contributor saw for tags, in this order. Do the same for your feature with its own tables. Take the rows from the
running copy when you can, and say which rows are made up.

## 1. What is a table?

Like a sheet in Excel: **one row for each thing, one column for each fact about it.** This is `visits.visit`, with three of
its columns:

| row_id | title | created_by |
|---|---|---|
| VIS-1 | Check the gate | Administrator |
| VIS-2 | Repair the lift | Administrator |
| VIS-3 | Paint the fence | Administrator |

`row_id` is how everything else points to a row. Titles can change or repeat, but this can't.

Visits is only one table. Tickets is another, and an app can add more. **People want to tag rows in any of them.**

## 2. So where does the tag live?

**Way A: an extra column on the visit**

| row_id | title | tags |
|---|---|---|
| VIS-1 | Check the gate | customer visit, urgent |

- **Easy:** you see it right there.
- **Prevents:** who added "urgent"? There is one box for two tags, so nowhere to say. Every table also needs this extra
  column, Tickets included.

**Way B: a tags table for each table**

| visit | tag | created_by |
|---|---|---|
| VIS-1 | customer visit | Meena |
| VIS-1 | urgent | Meena |

- **Easy:** each tag has its own row, so there's room to say who and when.
- **Prevents:** Tickets needs its own tags table, and so does every table after it.

**Way C: one tags table for everything**

| ref_table | ref_name | tag | created_by |
|---|---|---|---|
| visits.visit | VIS-1 | customer visit | Meena |
| visits.visit | VIS-2 | urgent | Meena |
| visits.visit | VIS-3 | waiting for parts | Meena |
| *tickets.ticket* | *TICK-12* | *urgent* | *Arun* |

Two columns do the pointing: `ref_table` says **which table**, and `ref_name` says **which row** in it.

- **Easy:** any table can have tags, even one an app adds next year. Nobody builds anything new.
- **Prevents:** the database can't check by itself that VIS-2 really exists, because the pointer could lead to any table. Our
  code has to take care of that.

**Way C is what Featherbase has.** The real table is `tag_link`. It also has `created_at`, and `tag_key`, the plain spelling
that makes "E-mail" and "email" one tag.

## 3. "Call it 'very urgent' from today"

**In Way C, the word is written on every row:**

| ref_table | ref_name | tag |
|---|---|---|
| visits.visit | VIS-1 | urgent → **very urgent** |
| visits.visit | VIS-2 | urgent → **very urgent** |
| *tickets.ticket* | *TICK-12* | urgent → **very urgent**? |

It can be done: the server can change all the rows in one go. But should the ticket change too? Nothing in the table tells us
whether Tickets means the same "urgent".

**Way D: give tags a table of their own**

The `tag` table, one row for each tag:

| row_id | tag | when to use it |
|---|---|---|
| T1 | urgent → **very urgent** | Must be done today |
| T2 | customer visit | The customer will be there |

`tag_link` now points to it, instead of holding the word:

| ref_table | ref_name | tag_id | created_by |
|---|---|---|---|
| visits.visit | VIS-1 | T1 | Meena |
| visits.visit | VIS-1 | T2 | Meena |
| visits.visit | VIS-2 | T1 | Meena |

One cell changes, and every visit follows.

- **Easy:** rename once. Tags can also have facts of their own, such as a note or a colour you choose. Way C has nowhere to
  put those.
- **Prevents:** tags tidying themselves up. A tag nobody uses stays until someone removes it.
- **It also raises new questions:** who may rename a tag for everyone? And a tag like "closing the shop" now sits in a list,
  so we must take care not to show it to the wrong person.

**Can we move from C to D later? Yes.** Make one row for each different word, then replace the word with its number. Nothing is
lost. So choosing C today isn't a trap: it's the simpler start.

The question that parts C from D, for any feature: **is this just a word, or a thing we want to say something about?** Once you
want to say something about it, it needs its own table.
