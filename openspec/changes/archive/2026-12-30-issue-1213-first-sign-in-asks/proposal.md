## Why

Everybody on the staff exists once, from the staff list, with no email. One of them who first signs in with Google was made a second person, with no roles and no reports (#1213).

## What Changes

- Someone nobody here has the Google or Microsoft account of is asked first: "Do you have a StyleHR ID?", in the name of the instance's own staff service.
- With one, they sign in with it once. The account is linked to the person that opens, and they get its address where they have none.
- Without one, they go on as before.

## Capabilities

### New Capabilities

### Modified Capabilities

- `sign-in-and-accounts`: a first sign-in asks before it makes a second person.

## Impact

- `first-sign-in.ts`, the callback of both providers, a page of its own. No migration.
- Asked only where a staff service has a roster, the account is on an allowed domain and its method lets people link it themselves. Not in the staff service's test mode, which proves nothing.
- Not here: the offer to someone already signed in, and the list of people not linked to the staff list. Both end in a merge of two people, which isn't built.
