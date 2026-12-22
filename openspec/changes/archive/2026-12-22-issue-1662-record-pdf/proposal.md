## Why

Only the Admin can turn a record into a PDF, and only by printing the browser's page. A package's page can't offer one: a plain link to the platform's PDF carries no app versions, so it is refused once an app has had a migration (#1662, part of #1653).

## What Changes

- The UI kit gains a "Download PDF" button for a record. It downloads the PDF in its Table's print format, or a chosen format and letterhead, through the kit's own calls. It says so while the PDF is being made, and says why when it can't be.
- A package's page shows it with nothing declared. It signs in as the page does, by the cookie or the tab's stored sign-in.
- The Admin's print page shows the same button beside Print, carrying the format and letterhead chosen there.
- The PDF holds only what the person may read. A record they can't read is refused.

## Capabilities

### New Capabilities

### Modified Capabilities

- `printing`: a record's PDF can be downloaded from a package's page and from the Admin's print page.

## Impact

- UI kit: `RecordPdf.tsx`, in the one public list; it uses `download` from `platform.ts` (#1701).
- Admin: `pages/PrintView.tsx` shows the kit's button.
- Server: unchanged. `/api/print` already reads the record as the person.
