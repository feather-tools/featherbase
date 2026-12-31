## Decisions

### Tickets' two actions are named in the platform, not declared by an app

A private request is reached through a grant on rows a person created, so naming its raiser means handing the row over, which the platform keeps for a System Manager. Adding a person is an administrator's. Tickets' `create` and `change_raiser` need both.

**Chosen:** the platform names the app, the two actions and the two Tables in one place. In those two actions only, a caller who can read the request may hand it over; the readers of that ticket's history then follow it; and an address may be found or added as a person.

**Rejected:** a manifest declaration any app could make. It is the usual shape, but it would let every app installed later add people and give rows away, which the owner did not ask for. The platform already knows Tickets by name in the same way (comments that become tickets, MotherDuck reviews).

```mermaid
flowchart LR
  T[Tickets create / change_raiser] -->|hand over tickets.request, if the caller reads it| P[Platform]
  T -->|find or add by address| P
  A[Any other app or action] -->|refused as before| P
```

### Who added a person is history, not a new column

The person's `created_by` is whoever typed the address in, and their history names the ticket, in the entry the platform already has for "why this was done". **Rejected:** two new columns on Person, a migration for something only an administrator tidying up reads.
