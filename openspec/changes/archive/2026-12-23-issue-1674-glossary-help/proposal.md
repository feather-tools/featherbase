## Why

An app can ship the words its users must learn, but the "?" that explains a word is only in the Admin. On the app's own page a person has to guess, or the app writes help of its own (#1674).

## What Changes

- The UI kit gets `GlossaryHelp`, the Admin's "?". An app places it beside a word and names the Table or column the word stands for, or the word itself. Pressing it opens the term's meaning in place.
- Where no term matches, the glossary can't be read, or it can't be loaded, nothing is shown.
- The term's name in the help is a link to its record for someone who may open it.
- "Open in the glossary" is offered only to someone who can use the Admin, where the glossary is, and from an app opens in a new tab so the person stays in the app.
- The Admin's "?" is the kit's, on the same read.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `glossary`: help where a word appears works on any app's page.

## Impact

- `@featherbase/ui-kit`: `GlossaryHelp`, and the `GlossaryTerm` type.
- Admin: `GlossaryHelp.tsx` becomes a thin wrapper. No server change.
