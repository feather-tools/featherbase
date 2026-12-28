## Decisions

### The shared piece from #1653 is kept; no second one

Assigning, files, comments, retiring and the board already read and write through `platform.ts`. This change writes down how to use it and adds nothing to it.

### The bell can use it as it is

A person's unread count is a read, marking one read is a change that names the read's topic, and the platform's bar and the page both hear it. A notice arriving is an event on the person's own channel, `user:<their id>`, which `usePlatform().listen` takes. `live` names a record or a list only.

*Rejected: a `live` for a person now.* The bell is the only part that would use it, and it isn't designed yet. Whoever builds it can add it there if a second part needs it.
