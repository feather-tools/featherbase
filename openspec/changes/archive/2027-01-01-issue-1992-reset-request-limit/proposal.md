## Why

Anyone, signed in or not, can ask again and again for a password-reset email to someone else. Each request sends an email, so a stranger can flood a person's inbox and hurt the sender's reputation (#1992). Signing in, signing up and accepting an invitation are already limited; this was left out.

## What Changes

- Asking for a reset email counts against the same limits as signing in: so many requests for one name from one place, and so many from one place in all.
- Past the limit the request is refused with the limiter's usual answer, and no email is sent. The refusal is the same whether or not the account exists.
- The sign-in page says so, instead of saying nothing.
- **Unchanged**: how long a reset link lives, that it works once, and that earlier links still work after a further request.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sign-in-and-accounts`: repeated reset requests are slowed.

## Impact

- No migration and no new setting: the limits are the existing ones for signing in.
