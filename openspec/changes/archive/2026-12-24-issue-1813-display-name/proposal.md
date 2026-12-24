## Why

People are often known by a short name that is not in their staff record. A Person has nowhere to keep it, so searching for the name everyone uses finds nobody (#1813). The owner chose a display name, shown with the full name beside it: "Asha (Ashalatha Menon)" (24-Dec-2026).

## What Changes

- A Person has an optional **Display Name**. Empty, everything reads as today.
- Where it is set, their name reads **Display Name (Full Name)** wherever the platform names a person: in their line, and where the name stands alone. When the two are the same, it is said once.
- Every search for people finds a person by either name.
- Who may read and change it follows Full Name.
- **Unchanged**: the staff record's own name, the Full Name column, and how an @ mention is written. Nothing that brings people in from staff records writes a Display Name.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `person-line`: the name a line starts with.
- `finding-people`: found by either name.

## Impact

- One column on Person, and one function that puts the two names together. The places that made up a person's name themselves now use it.
