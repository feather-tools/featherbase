# ADR 0033: "App" is the one word, and an app is not a wall

**Status:** Accepted (owner, 23-Dec-2026) · **Date:** 2026-12-23 · **Supersedes in part:** [ADR 0030](0030-packages-and-modules.md) (its "Words" section, and the consequence that the words change everywhere) · **Issue:** [#1628](https://github.com/feather-tools/featherbase/issues/1628) · **Epic:** [#1629](https://github.com/feather-tools/featherbase/issues/1629)

## Context and Problem Statement

ADR 0030 took down the walls between apps and, to stop them coming back, retired the word "app":
what builders install became a *package*, and what people switch between became a *module*. The
rename itself had not started. The word "app" was in about 300 code files.

The owner's reason for renaming was that "the name was too tightly interpreted by claude, causing
many design level issues". Two things were behind that. The word suggests something
self-contained. And `CONTEXT.md` said so outright: an app "reaches the platform only through
declared extension points". Renaming would not have fixed the second.

The new words did not settle in use either. The owner, 23-Dec-2026: "It's much easier for me to say
tickets as an app". On the rename: "Renaming is mere cosmetic and could cause a lot of problems."

He also named the wall that matters most: "in the tickets, when I have a table that is living in
Featherbase, when I click on that, it takes me to Featherbase, which I don't want."

## Decision

Keep the word **app** and define it by what a person experiences, not by how it is built.

- **App**: something people open and switch between, such as Tickets, HR or the Admin. It can show
  any Table or page, whoever made it. It is not a wall.
- **Section**: a heading in an app's sidebar.
- **Featherbase**: the platform underneath. People see one part of it, the **Admin**, which is an
  app like the others.

*Package* and *module* are not separate ideas. A collection such as Merchandise, put together from
several apps' pages, is an app too. How an administrator puts one together is not designed yet.

Three rules go with the word:

1. **You stay in the app you're in.** Opening a record keeps the person there, whoever owns its
   Table.
2. **Only a person's permissions limit what they see**, never which app they are in.
3. **An app owns its Tables only for installing and upgrading**, so that two apps can't break each
   other.

## Considered options

- **Package, module and section, everywhere (ADR 0030).** Rejected: a wide rename, for words the
  owner does not reach for. In code, "package" and "module" already mean something else.
- **Package, module and section in documents and screens only.** Rejected: two words for one thing.
- **Keep "app", with a new meaning (chosen).** The code already says it. The definition, the rules
  and a test do the work the rename was meant to do.

## Consequences

- Everything else in ADR 0030 stands, including its test for walls and its list of the ones kept.
- There is no rename in code. Documents, specs and screens that already say "package" for an app
  go back to "app". Names in code and files, such as the site file's `packages` list, stay, and
  so does a Table's Module field.
- Rule 1 is not true yet: a record the app has no page of its own for opens in the Admin. Building
  it needs a design agreed with the owner first. A test then opens another app's record from
  inside an app and fails if the person has left it.
