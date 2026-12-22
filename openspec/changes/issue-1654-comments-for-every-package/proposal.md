# Comments for every package

Issue: [#1654](https://github.com/feather-tools/featherbase/issues/1654). Mockup agreed with the owner on 22-Dec-2026: `docs/design/mockups/comments/`.

## Why

A question asked in a comment gets buried. The person who asked can't see what is still unanswered, the person asked can't see what waits for them, and a useful link found along the way is lost in the comments. Comments also can't be shown on a package's own pages, so Tickets keeps its own.

## What people get

- Say what a comment is: a plain comment, a question, a note or a decision.
- Ask a question of one person. It stays open until answered, can be passed on, can have a date with one reminder, and is closed by whoever asked.
- Answer a comment in a thread, one level deep.
- Keep a note for everyone who can open the record, or only for yourself.
- One place that collects questions to me, questions I asked, my notes, and decisions, from every record the person can open.
- Follow a record's conversation, hear only when named, or mute it.
- The same conversation on a package's page as in the Admin.

## Capabilities

### New Capabilities

- `questions-and-notes`: what is asked, noted and decided, collected from every record.

### Modified Capabilities

- `comments-and-history`: kinds of comment, questions, threads, and notes only the writer sees.
- `notifications-email-and-webhooks`: who is told about a comment, follow and mute, and the reminder.

## Order of work

The server comes first. The panel's drawing is built beside it. Putting the panel on pages waits for the shared way a component reads the platform's data (#1653); the collected page and its sidebar row also wait for the list view (#1623) and stars (#1650). Turning a comment into a ticket, offered only where Tickets is installed, waits with them. The promises about those screens are added to these specs when they are built, before this change is archived.

## Not in this change

- Comments only support may read. The owner postponed this on 22-Dec-2026: Tickets' internal notes stay in Tickets as they are and are not shown in the shared panel.
