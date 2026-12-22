## Why

Since ADR 0030 (#1632), a grant to read an app's tables opens Featherbase like any other grant. The only role that opens Dash now also opens Featherbase, so app-navigation's scenarios about "a user who can open Tickets and Dash but cannot open Featherbase" describe nobody, and Jeyarama's tests of them can't be met. The scenarios here say what is now true. The manager decided the outcomes on 22-Dec-2026, following access-explanation's "The page keeps the frame the person came from".

## What Changes

- Dash's reader can open Tickets, Dash and Featherbase, and the switcher offers all three.
- Someone with no grant of their own is offered only Tickets: a destination a person can't open is still never offered.
- Signing in still takes Dash's reader to Dash, and Featherbase shows them only what their roles reach.
- Their account pages wear Featherbase's frame on Featherbase's address, and stay Dash's on Dash's own address.
- Every other outcome is unchanged.

## Capabilities

### Modified Capabilities

- `app-navigation`: who can open what, the switcher's choices, the landing at sign-in, and the account pages' name.

## Impact

Specs only. The scenarios are tested in Jeyarama's platform suite (`client-apps/jeyarama/platform-suite/web`), which follows this wording.
