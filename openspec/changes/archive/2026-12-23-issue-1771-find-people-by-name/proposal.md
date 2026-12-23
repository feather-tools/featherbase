## Why

To mention, assign or share with a colleague, a person needs the right to read the Person Table, which opens far more than names. So most people's pickers are empty, or each app finds its own way round. The owner (23-Dec-2026, #1770): "every app should be able to look at persons by name. I don't think that should be in any way secret."

## What Changes

- Anyone signed in finds any colleague by name or email, in any app. The app declares nothing.
- What they see is the name and the email. Two people with the same name are told apart by job and store.
- It works in mentions, assigning, sharing, a column that links to a person, and a list's filter on a person.
- A person's name shows wherever a record names them. It is a link only for someone who may open that person.
- Nothing else of the Person Table opens.
- Whoever may read people still finds them by username or employee code, and sees which one matched.
- **Narrower than today**: a line no longer shows a username or a code that isn't what found the person, and someone switched off is no longer offered.

## Capabilities

### New Capabilities

- `finding-people`: finding a colleague by name, what is shown of them, and what stays closed.

### Modified Capabilities

- `core-forms`: the person picker finds by name or email for everyone, and by username or employee code for whoever may read those.
- `assignments-tags-and-rules`: assigning to a person found by name.
- `comments-and-history`: naming one of two people with the same name, and a person a change names.
- `actor-names`: a person is named to everyone signed in; the narrower rule stays for automations.
- `tickets-assignees`: names no longer depend on who may read people.

## Impact

- The server's people search and names, the kit's person picker and assign box, comments, and an app's own people calls.
- Tickets stops keeping its own copy of people's names.
- No change to who may read, list, export or search the Person Table.
