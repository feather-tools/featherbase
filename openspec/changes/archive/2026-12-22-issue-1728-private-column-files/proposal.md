## Why

A file put in a record's file column in the Admin is public: anyone with its link opens it without signing in, while files on a record (#1657) are private. Siraj, 22-Dec-2026, asked whether new files attached in the Admin should be private by default: "Yes, private" (#1728).

## What Changes

- A file put in a record's file column (Attach, Attach Image) is private, in the Admin as on any package's page: it opens for whoever may open the record.
- A private file chosen on a record, new or changed, is tied to the record when it is saved, in the same change: only a file the record's own file columns point to, that this person uploaded for that Table and that no row holds yet. A refused save ties nothing, so nobody else can open the file. A public file is never tied, so files uploaded before stay as they are.
- Where a record is only read (the read-only form, the row pane), its file is a link that opens it, by the name it was given.
- A column whose files people see without opening its record says so in its metadata, `public_files`: the site's logo (on the sign-in page), a person's picture and a glossary picture (migration 0196). Only the platform's migrations and an app's manifest set it, and only on a file column; the Admin shows it beside the column's type and cannot change it.
- Files uploaded before stay as they are.

## Capabilities

### Modified Capabilities

- `files-and-sharing`: a file column's files are private unless the column says they are public; files chosen on a record open with it once saved.

## Impact

Server: `column_def.public_files` (0196), the Table routes, the manifest's column rule, the save of a record. Web: the kit's upload control and the Admin's form, a Table's column settings.
