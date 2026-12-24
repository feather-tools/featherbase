## Why

The same person reads differently from one place to the next. On Link MotherDuck Accounts a suggestion reads "Name · code · role at place", the search box under it "Name · email", and an account already linked only the name. The owner (24-Dec-2026, #1810): "Consistently everywhere, we should display the same information." And: "so that an employee is always shown in the same way."

## What Changes

- Wherever a person is described, the line reads **name · code · role at place**, from one piece.
- It is the same for a person being chosen and one already chosen or linked.
- The code is the one the app that describes people gives, where the viewer may read it. Without that, it is the identifier systems' own.
- A person is found by either code.
- Someone the app says is not staff reads **Consultant** or **Vendor**, by their External Label, or **External** with none, in place of code, role and place. "Not on the staff list" goes.
- **Unchanged**: someone who may not read a person's record sees the name and email, and the role and place only to tell two people with one name apart.
- An app that describes people that is slow, failing or missing leaves out what it would have said, and holds nothing up.
- A name inside a sentence or a list column stays a name.

## Capabilities

### New Capabilities

- `person-line`: how a person is described wherever they are shown, and which code is theirs.

### Modified Capabilities

- `finding-people`: the picker's line for whoever may read the person, and finding by either code.
- `search-and-explore`: a person in search reads the same line.
- `motherduck-accounts`: suggestions, linked accounts and tickets read the same line.

## Impact

- The server's Person Label, people search, View as, MotherDuck Accounts and the account line; the kit's person picker and Person Label; the Admin's screens that show one person.
- The Person page no longer gives a viewer a code from the app that they could not otherwise read.
- Client apps draw it with `PersonById` from `@featherbase/ui-kit`; their own versions go in their own repositories.
