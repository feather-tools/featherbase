---
name: ux-devx-review
description: Walk a person through owning a change before it merges, first as its user (UX), then as the developer who will maintain it (DevX), one question at a time, the person answering first. Use when someone wants to review a feature or PR themselves, asks what to look at before merging, wants the developer's perspective, or asks to try this review on a PR. For a review done by an agent, use feather-code-review.
---

# UX, then DevX

> Tests, outside in, are the best way to understand a feature. Data first is the best way to decide whether to accept it,
> because data is the hardest thing to change later. Use both, in that order.

The person decides; you guide. Nobody reads code line by line here. A few ideas find what matters.

**This is what we have as of now, not a standard.** The same goes for the documents, decisions and code you read along the way:
they say what was decided and why, for the needs of that time. Ask whether the reason still holds. When a real need of this
feature conflicts with any of it, or you see a better way:

- **Take the most sensible option and carry on.** A real need is someone's, today; not one we might have later.
- **Say so:** offer it to the person, or write it on the PR: what it said, what you did, and why.
- **Ask first** only where it can't be undone, or where it changes who may see or do what.

At the end, [leave the skill better](#leave-it-better-than-you-found-it).

## Before you start

**Set everything up yourself.** They name a PR; the rest is your work. Find the folders on their computer, and ask only when there
is more than one, or none.

- **Bring it all up to date.** `git fetch origin` in the PR's repository, and in Featherbase when the PR is in an app's own
  repository. Take the skills from Featherbase's latest `main`. Never throw away or stash their unsaved work: when a folder is
  in use, work in a worktree of its own.
- **Get the PR into a worktree,** and merge the latest `main` into it there, so that they review it with everything that exists
  today. Tell them if that conflicts. Don't open its description, comments or reviews yet: they hold the answers. The same goes
  for its change under `openspec/changes/`.
- **Have it running for them,** unless a copy already is, as that repository's `README.md` or `CLAUDE.md` says. Give them the address, the
  sign-in, and a few made-up records. For the rules, make a second person with fewer rights. If it can't run, say why and go on
  without it.
- **Ask one thing: UX, DevX or both,** unless they said. Learning mode is on unless they turn it off: they answer first, and the
  DevX part ends with the explain page and the quiz.

Say in a few plain lines what you set up, then start.

## How to run it

- **One stop at a time, one question per message.** Each numbered point below is a stop. Say in a line or two what it
  looks at, show what they need to judge it (a screen, a test in plain words, a small picture of the data), then ask the
  one question that matters most here. The others are follow-ups.
- **They answer first.** Give your own view after theirs, and push back when you disagree, with the reason. Until then
  show what is there, never why it is so or what is missing.
- **Plain words.** No code unless they ask; link to the file instead. Explain a new term the first time.
- **Check before you claim.** Read the code or try the screen; say when something is a guess.
- **Write down each decision** as it is made: what was chosen and why.
- Change no code in the PR unless they ask, and never merge it.

## Part 1: UX, as the person using it

Starts with a mockup, and goes on in the running feature until the PR is ready. Have them use it, not read about it.

1. **Is it simple?** Could someone new pick it up without being told? Give them a small task to do, not a tour.
2. **Is it consistent?** Does it work like the rest of our product, and like other software they already know?

**Peek at two things while it is still a mockup** (skip this once it is built): what will we store, and who may
do what? The answers can change the screen, so leaving them to Part 2 can mean doing part of the UX again.

## Part 2: DevX, as the person maintaining it

Starts when the UX is settled and the PR is ready.

### First understand it: the tests, outside in

`docs/TESTING.md` has the four kinds. From the person inwards:

1. **User journey:** a tour, in a real browser. One person's ordinary day with this feature.
2. **Screen test:** what the screen decides: typing, the keyboard, what a refusal looks like.
3. **API test:** what the server decides: who may, what is stored, what is refused.
4. **Unit test:** a calculation with many odd inputs.

Read the journey in full, and only the names of the others; open one when its name surprises you. **What else would you
expect it to promise?**

- **The journey is create, read, update and delete, told as one person's ordinary day.** No errors, none of our own words. For tags:
  *Meena opens a visit and adds "customer visit" and "urgent". On the second visit both are offered, and she picks one. On
  the third she adds a new one. She goes back to the first, where both still are, and removes one.* Using several records and
  coming back is where the surprises are.
- **A missing letter is a question, not a fault.** Tags have no update: a misspelt one is removed and added again. Is that all right?
- **One journey is often enough.** Two questions for a second: would it break someone's trust (something private seen, work
  lost, *"the payment failed: was I charged?"*), and does it take the whole system to show it?
- **Each promise has one home:** ask *who decides this?* None tested twice, none left out.
- **A good name is not proof.** Pick one rule, take it away, and see whether a test notices.

### Then decide: hardest to change first

Show data, rules and patterns on real tables from this change, the way the building skill does it:
[data](../guided-ux-devx-build/data-example.md), [rules](../guided-ux-devx-build/rules-example.md),
[patterns](../guided-ux-devx-build/patterns-example.md).

1. **Data.** What do we store? What would be painful to change once it is full?
2. **Business rules.** Who may do what, and what must always be true? Does the server hold to it, or only the screen?
3. **Patterns.** Does it follow a way we already have, or start a new one that others will copy? Does it belong to the platform
   or to the app, and could it be lifted out later?
4. **Complexity.** Which part is hardest to explain? What could we drop, or move, so that it goes away?
5. **Failure.** What if it is slow, done twice, or done by two people at once?

### The two ideas behind the questions

Follow-ups for Patterns and Complexity. Use them on the code and on the tests, which are code too.

- **Easy to change** (*The Pragmatic Programmer*). Name one likely change. How many places would have to change? One is
  good. *In tests:* if we rebuilt the inside and users noticed nothing, would the tests still pass?
- **Deep modules** (John Ousterhout, *A Philosophy of Software Design*). A good part does a lot and asks little of
  whoever uses it. Could someone use it from its short description alone, without reading its inside? *In tests:* does
  each one check a promise from the outside, and fail if that promise breaks?

A sign of both going wrong: **complicated code on the screen often means a rule lives in the wrong place.**

## Finish

- **In learning mode,** make the explain page (the `explain-diff` skill, small mode) and let them read it. Then the quiz on data and
  rules, as in step 5 of the `guided-ux-devx-build` skill.
- For whatever they want changed, agree what happens before merging and what becomes an issue. Then look at the UX again
  wherever the change touched it.
- Only now read the PR's text and earlier reviews, and list what those saw that this review did not, and the other way round.
- **[Give Siraj the whole of it](../guided-ux-devx-build/for-siraj.md),** the conversation included.

## Leave it better than you found it

**Everyone who uses this, agent or person, has a say in it.** At the end, offer one improvement: best is something to cut, then
something wrong or unclear, then an example that beats the one here. If it was wrong or unclear, show the person the new wording
and put it in this PR once they agree. If it is taste, or seen only once, put it on [the lessons
issue](https://github.com/feather-tools/featherbase/issues/1873); what repeats comes back here. When a line goes in, look for
one to take out.
