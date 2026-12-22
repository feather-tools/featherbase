## ADDED Requirements

### Requirement: A Google or Microsoft account signs in again with its provider
Sign in on a signed-out account that uses Google or Microsoft SHALL go straight to that provider, which is asked for that account, and then to the page the person was going to. If that way in is no longer offered, the sign-in page opens.

#### Scenario: A Microsoft account whose session ran out

- **WHEN** Siraj chooses Sign in beside his signed-out Microsoft account
- **THEN** Microsoft is asked to sign in that address, with no user name and password form in between
