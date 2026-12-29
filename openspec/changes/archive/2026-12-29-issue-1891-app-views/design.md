## Decisions

### A Table of its own, kept 400 days

The Request Log has one row per server call and is written once. An opening is one row that changes while the person reads. As columns there it would be blank on almost every row, and the Request Log drops successful reads after 30 days. 400 days is what the Request Log keeps for what people did, and it covers a year. Both are the owner's to change.

### Each report is the whole story so far

The page sends everything it knows each time, numbered. The server keeps the highest number. A lost or late report costs only its own news, and nothing is worked out from a chain of events.

*Rejected: one row per event.* Every reader would have to rebuild the opening, and a missing event would change its meaning.

### Times are the server's

The page sends milliseconds since the opening, so a phone with a wrong clock still gives right times. A report puts the opening a little late, by the time it took to arrive, so the earliest one is kept, and every other time is so long after it.

### `fetch` with `keepalive`, not `sendBeacon`

Both outlive the page. A beacon cannot carry the sign-in header that some apps' pages use, so they would need a second way.

### Nothing while viewing as someone

The page reports nothing, and the server drops a report that arrives anyway.
