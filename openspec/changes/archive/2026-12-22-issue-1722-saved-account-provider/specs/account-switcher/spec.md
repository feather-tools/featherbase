## ADDED Requirements

### Requirement: A Google or Microsoft account signs in again with its provider
Sign in on a signed-out account that uses Google or Microsoft SHALL go straight to that provider, which is asked for that account when it gave us its address, and then to the page the person was going to, or to their own landing if they can't open it. If that way in is no longer offered, the sign-in page opens.

#### Scenario: A Microsoft account whose session ran out

- **WHEN** Siraj chooses Sign in beside his signed-out Microsoft account
- **THEN** Microsoft is asked to sign in that address, with no user name and password form in between


## MODIFIED Requirements

### Requirement: A held account ends as any session does
A held account SHALL stop working exactly when its session would: when it runs out, is signed out, when the person's sessions are ended, when the person is turned off, or when the sign-in method it used is ended. It then shows as signed out, with the reason, and Sign in opens the sign-in form with its ID filled in (a Google or Microsoft account signs in again with its provider instead).

#### Scenario: The person is turned off

- **WHEN** an administrator turns off RB while RB's account is held on Rony's browser
- **THEN** choosing RB's account does not sign in, and RB's account shows as signed out
