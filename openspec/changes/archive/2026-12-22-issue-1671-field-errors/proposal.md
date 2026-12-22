## Why

When a save is refused, the platform already says which field is wrong and why. A package's page gets only the message, so it can't show the words beside the box, as the Admin's form does. Issue #1671, the first of its parts; it can land by itself.

## What Changes

- A refusal the SDK throws (`ApiError`) carries the platform's error type and its words for each field it names, from an action, a read, a row's save or an upload.
- An answer without them gives the same refusal as before.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `core-forms`: a package's page learns which field a refused save is about.

## Impact

- `@featherbase/sdk`: `ApiError` gains `type` and `fields`. No package reads them yet; nothing that reads `message` or `status` changes.
