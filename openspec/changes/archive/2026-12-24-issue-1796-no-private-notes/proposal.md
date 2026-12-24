## Why

A note could be kept to oneself. The owner: "let us remove the concept of private note from the platform." (24-Dec-2026, #1796)

## What Changes

- A note, like every other comment, is seen by everyone who can open the record. The choice of who sees it is gone from every place a comment is written or listed.
- **A note already kept private becomes an ordinary note**, with its replies, its files and what its edits changed. The owner, asked what should happen to them: "they wll become public". It tells nobody, and does not change who wrote the note or when.
- This can't be undone by going back a version: which notes were private is not kept. So each live site's private notes are counted before its upgrade, by the flag alone, and a fresh backup is taken.

Not part of this: support's internal notes in Tickets, which only support reads.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `comments-and-history`: the exception for a private note goes, and so does the requirement about keeping one.
- `act-as`: a person acting as someone reads the record as that person does, notes included.
- `notifications-email-and-webhooks`: a mention in a note is told like any other.

## Impact

- **Server:** the column, its reading rule in the database, and its special cases in lists, history, deletion records, webhooks and email rules.
- **UI kit:** the "Seen by" choice, the "Only you" mark, and a column of Questions And Notes.
- **Anyone calling the platform directly:** a comment that still says it is private is refused, so nothing meant as private is published by mistake.
