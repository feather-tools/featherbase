## Why

A tag is a word written on each tagged record. So "call it 'very urgent' from today" means changing every record, and there is nowhere to write when to use a tag.

## What Changes

- A tag is a record of its own, in the Table `Tag`: the word, the Table it is used on, and when to use it. It is renamed once, and every record that has it shows the new word.
- Each Table has its own tags, as it has been offered only its own since #1656.
- The Admin's list and form are where a tag is changed. Administrators may; others once they are given the right on `Tag`.
- "+ Tag" says under each tag when to use it. The line of tags on a record stays as it is.

## Capabilities

### New Capabilities

### Modified Capabilities

- `assignments-tags-and-rules`: a tag is renamed once and says when to use it; a tag has one spelling, whoever reads it.

## Impact

- Migration `0231_tag.sql` rewrites every tag of a live instance, so it is rehearsed on a restored snapshot first. An instance with a Table of its own named "Tag" stops there and must rename that one first.
- The server's tag routes answer as before, with a `note` more; the kit's list of tags draws it.
