## Why

Dashboards and charts are drawn only by the Admin, so a package that wants a count or a chart beside its own records has to build one. Issue #1664, part of #1653.

## What Changes

- The UI kit shows a whole dashboard by name, one number, or one chart. A package places it and declares nothing; the Admin's dashboard page draws the same part.
- Each reader's numbers come only from rows and columns they may read, as today.
- A number or chart that can't be shown says why in plain words: nothing to show, not allowed, or not answered.
- A bar that stands for a record, such as a person or a shop, shows its name as a link to it.
- A chart that counts a report's rows by group counts all of them. It counted only the first 500.

Viewing only. Building a dashboard stays in the Admin. Who may open a dashboard doesn't change: it takes read access to the Dashboard Table, while a single number or chart takes only read access to its own Table or report.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dashboards-and-home-pages`: the same numbers and charts on any package's page, and what one says when it can't be shown.

## Impact

- UI kit: `Dashboard`, `NumberCard`, `Chart`, `CHARTS_TOPIC`.
- Server: one read for every chart, `GET /api/chart`, in its own route file. It replaces `POST /api/report_chart`.
- Admin: `DashboardView.tsx` becomes a thin wrapper.
