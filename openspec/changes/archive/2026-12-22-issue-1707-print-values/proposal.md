## Why

A printed record shows its values as stored: an amount as "4200.000000000", a day as "2026-12-22". Since #1662 anyone can download a record's PDF from a package's page and send it on, so it must read the way the Admin shows the record. Issue #1707.

## What Changes

- A printed value reads as the Admin shows it, in the plain layout, in a sub-table and through a print format's or letterhead's `{{ column }}`:
  - an amount with its currency at the currency precision;
  - a decimal at the float precision;
  - a day as DD-Mon-YYYY;
  - an instant on India's clock;
  - a choice by its label.
- A template that formats a value itself names `{{ raw.column }}`, the value as stored.
- The Admin's print page and the server's PDF use one definition, so the file and the page shown agree.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `printing`: values print as the Admin shows them, still as text; `raw.<column>` gives the stored value.

## Impact

- `shared`: `printedValue` and `printedFields`. The amount formatters move here from the UI kit, which re-exports them.
- Server: `print.ts`, for the PDF and the emailed PDF.
- Admin: the print page.
- A print format made in a live instance that adds a currency symbol to `{{ amount }}` itself would show it twice; it should name `{{ raw.amount }}`. No template in this repository or the client's does.
