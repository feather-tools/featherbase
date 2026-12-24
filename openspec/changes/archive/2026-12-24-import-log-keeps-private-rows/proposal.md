## Why

A Table with an access policy keeps private rows from everyone but their maker, a System Manager included. The Import Log told any System Manager the Table, how many rows an import added and each row's id (#1863).

## What Changes

- An entry of the Import Log about such a Table is there only for whoever did the import, and for someone who may see every row it wrote: the rule the Access Log follows.
- The history of whole file-imports, which reads the same log, follows it too.

## Capabilities

### Modified Capabilities

- `mandatory-work-privacy`: the record of an import is as private as the rows it wrote.

## Impact

`apps/server/src/mandatory-access.ts`, `import-batches.ts`. No migration, no new screen. Past imports and undo stay as they are.
