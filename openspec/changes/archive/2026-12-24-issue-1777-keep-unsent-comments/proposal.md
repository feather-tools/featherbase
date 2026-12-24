## Why

Someone types a comment, opens another record or the full page before sending it, and comes back to an empty box. The words are gone without a warning (#1777).

## What Changes

- Words not sent yet stay with their record: a new comment, and a reply, answer or edit under a comment. So do its kind, the person asked, the date and who may see it.
- They are there when the record's comments are drawn again in the same tab: beside the page, on the full page, after Back, after a reload, in an app or the Admin, and in Questions And Notes.
- They go once sent, cancelled or cleared, and when the person signs out.
- They are only ever shown to the sign-in that wrote them, looking as the same person: never to someone else, nor across View as or Act as.
- An edit of a comment whose words were changed meanwhile says so before it is saved.

Picks the owner can change: a reload keeps the words, a new tab or another device does not have them, and closing the tab does not warn. The box takes no files today, so there is no unsent file to keep.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `comments-and-history`: words not sent yet are kept for their record and their writer; an edit never replaces newer words unnoticed.

## Impact

- **UI kit:** the comments panel and Questions And Notes. Apps get it from the platform at run time, with nothing to set and no new version.
- **Server:** the answers those two draw from say whose they are.
- **Web:** signing out forgets the words.
