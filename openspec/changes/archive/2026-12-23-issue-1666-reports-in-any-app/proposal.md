## Why

A saved summary and a script report open only in the Admin, so an app that wants one beside its own records has to build it again. Issue #1666, part of #1653.

## What Changes

- An app's page shows a saved report by its name, a summary or a script report, with its filters and its export. The app declares nothing. The Admin's two report screens draw the same parts.
- Viewing, filtering and exporting only. Choosing columns and grouping, saving a report and pinning its chart stay in the Admin.
- A saved summary leaves out a column its reader may not read and says so. One that groups or filters by such a column is not shown to that reader, and says why. Until now either one failed with "Unknown selected field".
- A record a summary names, in a link column, a group or a bar, reads by its name and links to it. The exported file says the same names. Until now both showed the stored ID.
- A script report can be exported as it was answered, in the Admin too. Who may run one does not change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `reports-and-charts`: a saved report on any app's page, what a reader with fewer columns sees, and exporting a script report.

## Impact

- UI kit: `SavedReport`, `SummaryReport`, `ScriptReport`; the spreadsheet library, loaded only when someone exports to XLSX.
- Admin: `ReportView.tsx` keeps the tools that build a report; `ScriptReportView.tsx` becomes a thin wrapper.
- Server: the export log (`/api/access_log`) can name the record exported, so a script report's export says which report.
