## Why

On the sign-in page, **Sign in** beside a Microsoft or Google account whose session ended opened the user name and password form. That person has no password, and a password manager writes in the empty box: on a live site it read "Passwords not saved". Issue #1722.

## What Changes

- Sign in on such an account goes straight to Microsoft or Google, asking for that account by its address, and comes back to the page the person was going to. The Account menu's signed-out accounts do the same.
- Accounts that sign in on a form of ours (a password, a connected service) are unchanged, and so are the "Sign in with Microsoft" and "Sign in with Google" buttons, which still show the account picker.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `account-switcher`: how a signed-out account signs in again.

## Impact

- Admin: the sign-in page and the Account menu.
- Server: the Microsoft and Google start routes take the standard `login_hint`.
