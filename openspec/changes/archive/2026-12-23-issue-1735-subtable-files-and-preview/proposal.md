## Why

Files put in a record's file column are private and open for whoever may open the record (#1728). Two gaps are left (#1735). A file in a sub-table row was never tied to the record, so people who may open the record can't open it. And on a new record, the person who just uploaded a file sees a broken preview until the save, when their role may add files but not read them.

## What Changes

- Saving a record also ties to it the private files its sub-table rows point to, on the same terms as its own file columns: uploaded by the person saving, for the sub-table or the record's Table, and on no record yet. The file belongs to the record, never to the row, so moving or deleting the row changes nothing about who may open it.
- A file put on a saved sub-table row itself (a checklist line's photos) stays on the row, where its page looks for it, and opens for whoever may open the row's record. A save moves it onto the record when a column of that row holds it.
- A record's list of files leaves out one kept in a sub-table column, or a whole sub-table, that the reader may not read.
- Until a private file is on a record, the person who uploaded it for a Table may open it, while they may still read that Table. Nobody else gains anything, and they get no link that works on its own.
- No stored file is changed by the upgrade. A private file already uploaded for a sub-table row is tied the next time its uploader saves the record.

## Capabilities

### Modified Capabilities

- `files-and-sharing`: a sub-table row's file belongs to the record; the uploader may open a file that is not on a record yet.

## Impact

Server only: the save of a record, opening a private file and its signed link, and a record's list of files.
