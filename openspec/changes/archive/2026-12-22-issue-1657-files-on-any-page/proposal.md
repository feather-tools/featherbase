## Why

A package's page can upload a file to a record, but can't show, open or remove the record's files the way the Admin does (#1657). Even in the Admin, someone who can open a record sees none of its files unless a role lets them read files in general. Siraj, 22-Dec-2026, on whether everyone who can open a record should see its files: "Yes, everyone".

## What Changes

- Everyone who can open a record sees its files and can open them. The server decides who can open the record.
- The Admin's list of a record's files becomes a part of the UI kit, so a package's page shows the same part on the same files, and declares nothing.
- A file added from a record's file list is private: only someone who can open the record can open it. Until now the Admin's list stored it as a public file, which opens for anyone with its address.
- Who may add and who may remove a file does not change. Adding is now offered to everyone the server already accepts it from: someone who may change the record, without any right to files in general.

## Capabilities

### New Capabilities

### Modified Capabilities

- `files-and-sharing`: a record's files are seen by everyone who can open the record, on any page that shows them, and a file added there is private.

## Impact

- Server: one new route that lists a record's files, in a file of its own. A row's capabilities say `upload` by the rule the upload route already applies.
- UI kit: `Files.tsx`, in the public list.
- Admin: `components/Attachments.tsx` becomes a thin wrapper.
- Files already attached keep the privacy they were stored with.
