## Why

People often type in a ticket for somebody else: a request comes by mail or in a call. Tickets then shows the wrong raiser, because only a System Manager could name the real one, and no screen offered it (#1961).

## What Changes

- Anyone who may raise a ticket names who asked for it: a person, or an email address.
- Anyone who may read a ticket's details corrects its raiser later, with a reason. On a private ticket, seeing the title is not enough.
- Whoever typed a ticket in keeps reading it, whoever its raiser is.
- An address nobody has adds that person to Featherbase. Being added is not being let in: they hold no role and no way to sign in until an administrator gives them one.

## Capabilities

### New Capabilities

### Modified Capabilities

- `tickets-raiser`: who names and corrects the raiser, and naming one by email address.
- `tickets-type-transitions`: whoever typed in a private ticket reads its details.
- `tickets-moving-a-ticket`: a change of raiser is read by those who read a ticket's moves.
- `sign-in-and-accounts`: a person added by their address waits to be let in, by every method.
- `transactional-runtime-actions`: Tickets' own two actions hand over a request and find or add a person.

## Impact

- `example-apps/tickets` 0.2.40, with an empty upgrade step. No migration of the platform.
- A first sign-in from the staff roster is now held when its ID is the address of a person already here, as the roster link already does (#1270).
- The clients' own copies of Tickets follow in their own repositories.
