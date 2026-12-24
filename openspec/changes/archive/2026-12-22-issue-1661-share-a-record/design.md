## Decisions

### D1. One database view says which shares are in force

Every check of who may open a record reads the view `share_in_force`, which leaves out a share whose last day has passed. A test fails if server code decides access from the `share` table itself. The day is the instance's own (its time zone setting). Rejected: a nightly job that deletes ended shares, because a late or failed job would leave a record open. Rejected: repeating the date check in each query, because seven places read shares and the eighth would forget it.

```mermaid
flowchart LR
  P[A person shares a record] --> S[(share)]
  A[An app names its readers] --> S
  S --> V{{share_in_force}}
  V --> R[Open, list files and comments, change, name people]
```

### D2. A share knows whether an app or a person gave it

An app replaces the readers it named as a set: Tickets does so whenever a ticket's assignee changes. Shares people give are marked apart, so that step leaves them alone. Rejected: telling them apart by who made them or what they allow, which is today's guess and would take a person's share away with the old assignee's.

Read-only shares already on an app's Tables are marked as the app's, because that is how the app treats them today.

### D3. Whoever can open the record without a person's share may share it

The server opens the record as the sharer, with every share a person gave left out, through the same code that opens any record. If it opens, they may share it. That one rule gives both answers the owner chose: anyone who can open it may share, and a share stops with the person it was given to. A ticket's assignee counts as able to open it, since the app named them. Rejected: a "may share on" tick on each share, which the platform had and nothing used.

### D4. Nobody shares more than they see

A share shows the whole record, columns marked sensitive included. So someone from whom part of the record is hidden can't share it, and only someone who may change all of it can let others edit. Rejected: limiting a share to the sharer's columns, because each share would then need its own column list, kept right as roles change. That can come later without changing what is stored now.

### D5. A person who reads through a share gets no link that works by itself

A private file normally opens through a link that works for a few minutes without a check. Someone who reaches the file only through a share gets its plain address instead, which is checked every time, as already happens while viewing as someone. Rejected: keeping the short-lived link, because a share taken back would leave its files open.

### D6. Sharing is written in the record's own history

Each share, change and take-back is an entry in the record's history, beside its edits. An app reads it with the rest of the history, so Tickets shows it without keeping a second copy. Rejected: an entry in Tickets' own log, because the platform gives the share and an app's log could miss one.

### D7. A share also tells how the record is laid out

A record's page is drawn from its Table's description: the columns, their labels and choices, never another row. That description was given only to people whose role reads the Table, so the person a record was shared with could be given it and still see an empty page. Someone who holds a share in force on the Table now gets the description, and loses it with the share. Rejected: sending the description inside the record itself, because every page and app already asks for it in one place.

### D8. A record its app looks after is shared only for viewing

Where an app names who reads a record, as Tickets does for a private ticket, the app's own actions are what change it, and a direct edit is refused. A share to edit would promise something the record then refuses, so the server offers viewing only, on every page. Rejected: a setting on the app's own button, because the Admin's page of the same record would still offer editing.

### D9. Having been shared never holds a record back from being deleted

A record with history, comments or files can't be deleted, so that no one's work is lost. Anyone who opens a record may share it, so if that counted too, any reader could make any record undeletable. The sharing history and ended shares go with the record; a share still in force holds it back until it is taken back.
