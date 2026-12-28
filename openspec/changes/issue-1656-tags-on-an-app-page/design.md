## Decisions

### The shared piece from #1653 is kept; no second one

Assigning, files, comments, retiring and the board already read and write through `platform.ts`. This change writes down how to use it, and adds one thing: `keep`, for an answer that may be a little old.

### The bell can use it as it is

A person's unread count is a read, marking one read is a change that names the read's topic, and the platform's bar and the page both hear it. A notice arriving is an event on the person's own channel, `user:<their id>`, which `usePlatform().listen` takes. `live` names a record or a list only.

*Rejected: a `live` for a person now.* The bell is the only part that would use it, and it isn't designed yet. Whoever builds it can add it there if a second part needs it.

### The tags in use are asked for on the press, and kept for a minute

The list covers the whole Table, so it is worth neither a call on every page nor one on every press. It is read when "+ Tag" is first pressed; for a minute, pressing again on any record of the Table asks nothing; after that the old list is drawn at once while a new one is fetched. The person's own tags are put into the held list as they are saved. A number may so be a minute behind someone else's change, which does no harm to a hint. The record's own tags are never kept like this: they are live.

*Rejected: read it with the page.* Every page would pay for a list few people open. *Rejected: keep the numbers in a table of their own.* Each person may read different rows, so one stored number would be wrong for some and would tell of rows they may not read.

### Tags are a line under the heading, not a card

A tag is a detail: below the status, without a heading or a box. The Admin's Activity tab keeps people and files.
