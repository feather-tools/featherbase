## Why

Someone who may read a record but not change it saw "[object Object]" where the record holds a list of rows, such as a glossary term's words to avoid (#1755). The read-only form had no way to draw a list of rows, and the server refused the reader the layout of the rows it had already given them.

## What Changes

- A read-only record shows its lists of rows as rows, under the columns the person may read.
- Whoever may read a sub-table on a record may read the sub-table's layout.

## Capabilities

### Modified Capabilities

- `core-forms`: a read-only record shows its lists of rows.

## Impact

The Admin's read-only form and a list's opened row; the server's answer about a sub-table's layout.
