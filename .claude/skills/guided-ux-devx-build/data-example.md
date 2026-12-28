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

## 3. Now something ordinary happens

*"Call it 'very urgent' from today."* Look at Way C: the word is written on each row, so every "urgent" row has to change. To
change it once, the word would need **a table of its own**, with `tag_link` pointing to it.
