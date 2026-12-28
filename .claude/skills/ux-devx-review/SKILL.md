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

- Ask whether they want UX, DevX or both, unless they said.
- Get the PR into a worktree of its own: `gh pr view <n> --json title,headRefName,files`, then `gh pr checkout <n>` there.
  Don't open its description, comments or reviews yet: they hold the answers. The same goes for its change under
  `openspec/changes/`.
- Have it running for them, unless a copy already is: the worktree's own `.env` (CLAUDE.md, "How a piece of work goes"),
  then `./init.sh`. Give them the address, the sign-in, and a few made-up records. For the rules, make a second person
  with fewer rights.

## How to run it

- **One stop at a time, one question per message.** Each numbered point below is a stop. Say in a line or two what it
  looks at, show what they need to judge it (a screen, a test in plain words, a small picture of the data), then ask the
  one question that matters most here. The others are follow-ups.
- **They answer first.** Give your own view after theirs, and push back when you disagree, with the reason. Until then
  show what is there, never why it is so or what is missing.
- **Plain words.** No code unless they ask; link to the file instead. Explain a new term the first time.
- **Check before you claim.** Read the code or try the screen; say when something is a guess.
- **Write down each decision** as it is made: what was chosen and why.
- Change nothing in the PR unless they ask.

## Part 1: UX, as the person using it

Starts with a mockup, and goes on in the running feature until the PR is ready. Have them use it, not read about it.

1. **Is it simple?** Could someone new pick it up without being told? Give them a small task to do, not a tour.
2. **Is it consistent?** Does it work like the rest of our product, and like other software they already know?

**Peek at two things while it is still a mockup** (skip this once it is built): what will we store, and who may
do what? The answers can change the screen, so leaving them to Part 2 can mean doing part of the UX again.

## Part 2: DevX, as the person maintaining it

Starts when the UX is settled and the PR is ready.

### First understand it: the tests, outside in

Four kinds, from the person inwards, by the names in `docs/TESTING.md`:

1. **User journey:** a person using the real page, with the real server and database behind it. It lives in
   `apps/web/test/scenarios/` and needs no browser. An **E2E** test (Playwright, a real browser) is only for what a browser
   alone can show, such as layout.
2. **Web component test:** one part of the screen: typing, keyboard, slow answers, what a refusal looks like.
3. **Server integration test:** the rules, whoever asks: who may, what is stored, what is refused.
4. **Unit test:** one small rule with many odd inputs. Most features need none.

Read the journey in full, and only the names of the others; open one when its name surprises you. **What else would you
expect it to promise?**

What makes the tests themselves good, as far as we know now:

- **The journey is create, read, update and delete, told as one person's ordinary day.** No special permissions, no errors,
  none of our own words. For tags: *Meena opens a visit and adds "customer visit" and "urgent". On the second visit both are
  offered, and she picks one. On the third she adds a new one. She goes back to the first, where both still are, and removes
  one.* Using several records and coming back is where the surprises are.
- **A missing letter is a question, not a fault.** Tags have no update: a misspelt one is removed and added again. Is that
  all right?
- **One journey is often enough.** Two questions for a second: would it break someone's trust (something private seen, work
  lost), and does it take the whole system to show it? Even with two yeses, look first for a smaller test that can prove it.
  That a private record's tag is never offered is proved on the server.
- **The rest is MECE: no promise tested twice, none left out.** Each has one home, the smallest kind of test that can prove
  it. Within a file, group by one question only. For the tags part that is what the person is doing (seeing, adding,
  picking, removing); "when something goes wrong" would overlap with all four.
- **Seen to fail, for its own reason.** Before the feature exists every test fails, which proves little. Take away one rule
  at a time and see which test notices. For tags, taking away fifteen server rules showed five that no server test noticed. One was that
  you need to be able to read a record to remove its tag: the test was named "can neither see nor change its tags", and
  never tried to remove one. **So a good name is not proof either.**

### Then decide: hardest to change first

1. **Data.** Show it as Excel sheets with a few rows. What does this design make easy, and what does it prevent? What would be
   painful to change once it is full?
2. **Business rules.** Who may do what, and what must always be true? Does the server hold to it, or only the screen?
3. **Patterns.** How is the code designed and organised? Does it follow a way we already have, or start a new one that
   others will copy?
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

- For whatever they want changed, agree what happens before merging and what becomes an issue. Then look at the UX again
  wherever the change touched it.
- Save the notes in `~/explanations/YYYY-MM-DD-review-<pr>.md`: each stop, what they said, what you said, what was
  decided, and what surprised them. Only now read the PR's text and earlier reviews, and list what those saw that this
  review did not, and the other way round.

## Leave it better than you found it

It holds what helped so far, mostly while building tags. **Everyone who uses it, agent or person, building or reviewing, has
a say:**

- **As you go,** note what helped, what felt like paperwork, and what you had to guess.
- **At the end, offer one improvement.** Best is something to cut or shorten, then something wrong or unclear to fix, then an
  example from this feature that beats the one here. If nothing got in the way, say that.
- **Wrong or unclear:** show the person the new wording, and put it in this PR once they agree.
- **A matter of taste, or seen only once:** a comment on [the lessons
  issue](https://github.com/feather-tools/featherbase/issues/1873). Siraj reads those together, and what repeats comes back
  here.
- **Keep it short.** When a line goes in, look for one to take out.
