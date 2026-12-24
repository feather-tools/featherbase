## Why

An administrator added a person by hand, with an address on a domain the site allows for Microsoft. The person's first Microsoft sign-in was refused, because a switch nobody mentioned was off (#1828).

## What Changes

- Adding a person whose address a switched-on Microsoft or Google sign-in allows offers that first sign-in, already on, in plain words. It can be turned off.
- The record of someone who has never signed in, and whose first sign-in is not set up, says so, with one button that sets it up.
- The refusal stays, and says what the administrator does: open that person's page and press Set Up beside the method.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sign-in-and-accounts`: setting up a first sign-in when a person is added, and from their record.

## Impact

- **Server:** which first sign-ins an address is allowed, told to people who manage the system.
- **Web:** the new Person form, the Sign-In lines on a Person's page, two messages of the sign-in page.
- **Not changed:** the checks of a sign-in. It never links by itself to an account nobody marked, and the mark is used once.
