## Why

A file is attached from a panel deep on the page, or from a menu. The owner could not find it on a task (#1896). People talk about a file where they comment, so it belongs there.

## What Changes

- A file dropped on Comments And History, pasted into the writing box, or picked with its Attach button goes on the record at once.
- The writing box then opens, to say something about it. The comment says which files it is about, and shows them.
- Files put on without a comment are entries of the record's history: who attached them, and when.
- View can show the files alone, with the comments about them.
- The Attachments panel stays as it is, with the same files.

## Capabilities

### New Capabilities

### Modified Capabilities

- `comments-and-history`: attach files where people comment, and see them in the history.

## Impact

- A comment has one more column, `files`: the ids of files on the same record. Migration 0234 adds it.
- `GET /api/activity` also answers the record's files, those this person may see. Who may add, see or remove a file is unchanged.
- Every app's page with the platform's comments has it with the platform: where a Table offers comments it takes files there, also without Attachments of its own.
- Not in this change: files on a reply, and in Questions And Notes.
