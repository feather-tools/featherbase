## Why

Some MotherDuck accounts will never be linked to a person: somebody resigned, or it is a consultant's or a vendor's. Today only an External Consultant's login, a Shared Login and a Service Account can be marked so. For the others the only way out is to add a Person nobody needs, or to leave the login open (#1945).

## What Changes

- "Nobody in the company" becomes **Don't Link**, and the tab "Nobody's" becomes **Not Linked**.
- Its reasons are Resigned, Consultant, Vendor, Shared Login and Service Account. One must be picked, on the server too; a note is optional.
- Resigned also answers why the account was switched off or removed, so nobody is asked twice.
- Where MotherDuck lists a resigned person's account again, it comes back to be reviewed.
- Not Linked shows each login's reason and its MotherDuck status, and warns where a resigned person's login still works.
- What was marked External Consultant is now Consultant.

## Capabilities

### New Capabilities

### Modified Capabilities

- `motherduck-accounts`: a login is marked as not linked, for a reason.

## Impact

- Migration 0239 (the reasons, the stored External Consultant, and the column's label), `motherduck-review.ts`, `motherduck-accounts.ts`, the Link screen.
- `POST /api/motherduck_accounts/:id/decide` with neither a person nor a reason is refused; taking a decision back is asked for with `put_back`.
