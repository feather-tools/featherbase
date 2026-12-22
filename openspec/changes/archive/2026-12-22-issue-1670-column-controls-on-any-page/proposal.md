## Why

A package's page can now place the Admin's record and person picker (#1716), but every other field is still hand-built. Assets offers plain dropdowns, Tickets has its own date and choice boxes, and each one checks a column's type, choices and read-only state for itself. Issue #1670 asks for the Admin's form parts in the UI kit. This change is the second part: the field for any column, drawn as the Admin's form draws it. The sub-table grid follows in its own change.

## What Changes

- `ColumnField` in the UI kit draws one field of a Table: its label, a required mark, its description, the control for the column's type and the error the server gave it. Naming the Table and the column is enough; the kit reads the Table's details through the page's own client.
- `ColumnControl` is the control alone, for a page that draws its own label. It covers Check, Choice (with the column's labels), Date, Datetime, Int, Float, Currency, Text, Long Text, JSON, Data, Reference (the kit's `RecordPicker` or `PersonPicker`) and Attach or Attach Image (uploaded through the page's client). A read-only column is shown, not changeable.
- The Admin's `FieldControl` keeps what only the Admin shows (glossary help, notes about a setting from the instance's settings file, an unlinked source, a row that has left its view, the value as System Settings format it) and draws the kit's control inside them. The Admin's `AttachControl` moves into the kit.
- `test-apps/visits` gains a date, a kind, a done check, notes and a photo for each visit, set on its page.

## Capabilities

### Modified Capabilities

- `core-forms`: the field for any column on any package's page.

## Impact

`packages/ui-kit/src/ColumnField.tsx` (new) and its exports; `AttachControl` moves from `apps/web/src/components/` into the kit. `apps/web/src/components/FieldControl.tsx` draws the kit's control. `test-apps/visits` gets five columns. No server, route or data change.
