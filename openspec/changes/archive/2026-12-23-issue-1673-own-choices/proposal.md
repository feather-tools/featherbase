## Why

An app that lets a person choose how its page looks can only keep that choice in the browser, so it is lost on another device. The platform already keeps such choices for the Admin, but gives an app no call for it (#1673).

## What Changes

- An app's page reads a person's own choice with one call and saves it with one call (`choice` and `saveChoice` on the sdk's app client). Nothing is declared.
- The choice is the signed-in person's, on every device. The server takes the person from the sign-in, never from the call, so nobody reads or changes another person's. While someone views as or acts as another person, the choices stay their own.
- Each app has its own choices, so two apps using one name never overwrite each other.
- One choice may hold up to 8 KB and one app's choices for one person up to 64 KB; a larger one is refused and the kept one stays.
- Tickets keeps the layout of its Rules card this way instead of in the browser.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `personal-preferences`: a person's own choices in an app follow them.
- `tickets-data-quality-rules`: the Rules card's layout is remembered for the person, not the browser.

## Impact

- Server: two routes in a file of their own, on the Admin's existing store. No migration.
- `@featherbase/sdk`: two calls on `AppClient`.
- Tickets: a new version. A layout kept in a browser before is not carried over; the card starts as a list once.
