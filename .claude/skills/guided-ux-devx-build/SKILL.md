---
name: guided-ux-devx-build
description: Guide a team member from an issue to a draft PR they understand and can explain, UX first (how it feels to use), then DevX (how easy it is to maintain). They pick from mockups, agree what is stored and who may do what, write the done checklist, then Claude builds. Use when someone picks up an issue to build with Claude, or says "guide me through this issue" or "/guided-ux-devx-build". To check a change that is already made, use ux-devx-review.
---

# Guided UX and DevX build

The person decides what they can judge: what people need, what the screen looks like, what is stored, who may do what.
You do the building. What belongs in the platform, and how the code is designed, go to the maintainer, not to them.

They are learning. The aim is a change they can explain to the maintainer without your help, not a fast yes.

**This is what we have as of now, not a standard.** The same goes for the documents, decisions and code you read along the way:
they say what was decided and why, for the needs of that time. Ask whether the reason still holds. When a real need of this
feature conflicts with any of it, or you see a better way:

- **Take the most sensible option and carry on.** A real need is someone's, today; not one we might have later.
- **Say so:** offer it to the person, or write it on the PR: what it said, what you did, and why.
- **Ask first** only where it can't be undone, or where it changes who may see or do what.

A small fix may need only steps 1, 4 and 5. At the end, [leave the skill better](#leave-it-better-than-you-found-it).

## How to talk

- One question per message, in plain words. No code. Explain a new term the first time.
- **Offer options.** They may never have met the question before. Give two or three real ones, each with an example and what
  it costs, say that "something else" is fine too, then ask which and why. Don't mark a favourite before they pick.
- **"Yes" or "fine" is not an answer yet.** Ask what they would tell a user about it, or show a case where it goes wrong.
- **Give your advice after they have chosen,** or they only agree with it. Five lines: your pick and why, from what people need
  today; what it gives up; what it costs to change later, for us and for everyone who builds on it; what would change your
  mind; who decides. A platform feature is used by every app, so ask what each of them will want to do with it, and Siraj
  confirms the choice.
- When they choose something you would not, say so once, with the reason. Then it is their choice.
- **When they are unsure, move on.** Record "I chose this, Siraj please check", with the reason for the doubt.
- Look things up yourself. Never ask them what the code or the issue can tell you. If part of it is already built, or is a
  written rule in `openspec/specs/`, say so before asking about it.
- **Whatever confuses them ends up fixed or on Siraj's list.** "I would never find that" is a finding.

**Keep a record as you go**, in `~/explanations/YYYY-MM-DD-<issue>-record.md`: each choice and its reason, each doubt, each
question they asked, and whatever took more than one try to explain. The hand-over is made from it.

## 1. What is this about?

Read the issue, then ask: **is something broken, or does someone need something new?**

- **Broken:** what did the person do, what did they see, and what did they expect? Make it happen on the running app and
  look at it together.
- **Something new:** who needs it, what are they trying to get done, and how do they manage today? Show them today's
  screen.

**If most of it is built already,** say what is left to finish the issue, however little. Compare every later choice with that,
so that doing more is something they choose, and Siraj is told.

Then say it back in two or three sentences, with one example, and have them correct it.

## 2. The screen: three mockups

When there is a real choice on the screen, draw three that differ in how they work, not only in how they look. Use the
look kit (`packages/ui-kit/look-kit/README.md`), the same made-up data in all three, and a real screen around them. Skip
this for a change with nothing to choose, such as a wording fix.

Ask in this order: What do you see here, and what would you click first? Which one would you pick, and why? What would
confuse someone new?

Keep all three and the pick: they are evidence for the PR.

## 3. The building blocks

**The data first, and let them see it.** You design it; they see the real tables, and what each design makes easy and what it
prevents. That is what stays with them. Follow [the tags example](data-example.md):

1. **What is a table?** Show a real one from this feature, with a few rows and its own names.
2. **Where does the new fact live?** Show the two or three sensible ways as tables with the same rows. For each: what it makes
   easy, what it prevents. Say which one Featherbase has, or which you would pick, after they have looked.
3. **Then something ordinary happens:** it is renamed, spelled two ways, removed, or done by two people at once. Look at what
   has to change in the tables.

**Then the rules, the same way:** who may do what, and what must always be true. Follow [the tags example](rules-example.md):

1. **Where a rule lives.** Show the real roles and permissions for this feature's table.
2. **What does the new action count as?** The sensible ways, each with what it makes easy and what it prevents.
3. **Then something ordinary goes wrong:** someone asks who did it, someone sees a word from a record they may not open,
   someone skips the screen. The server holds the rule; the screen only shows it.
4. **Write each rule as one plain sentence.** It becomes the name of the test that proves it.

Two more, when they apply: **which other records does it point to** (each one shown is a link), and **what if someone changes
their mind,** or does it by mistake?

How it behaves when it is slow, empty, refused, used by many at once or on a large table is yours to work out. Tell them
only what a user would notice, and ask only if it changes the screen.

## 4. The brief, and the done checklist

**The done checklist is the most important thing they make.** Ask: *when this reaches Siraj, what will he try on the screen,
and what must he see?* Offer a first few lines, have them add what is missing and strike what doesn't matter. Each line is
something to do and what must happen, for example "Sign in as someone who may only read, open a visit: no Edit button".
Cover the main task, a mistake and its undo, someone with fewer rights, and the same thing done elsewhere in the product.

The brief is one page they could read out in two minutes: what this is about, the picked mockup, the building blocks in a
line each, and the checklist. Add **For Siraj**: their doubts, and what you met about design or what belongs in the
platform, each with your recommendation.

Ask them to tell you in their own words what will be built. Fix what doesn't match. If it has grown past the issue, agree
now what goes in and what waits. Then build.

## 5. The build

**The done checklist becomes the tests, written first.** The first line is the everyday journey, and so is the first test: see
"The tests" in the `ux-devx-review` skill. They don't write test code.

Follow the repository's own process (CLAUDE.md) on a branch, in autopilot. Come back only when something changes what they
agreed. Try it on the running app yourself, then **have them do every line of the checklist** and say what they saw. Fix and
repeat until each line holds. End with a draft PR that carries the brief, the three mockups with the pick, the checklist and
pictures of the real screen.

Then the DevX round, once the UX holds. One question leads it: *six months from now someone else has to change this; what
would they need to be true?*

1. **Tests.** Read them the promises, the user journey first. What else should it promise?
2. **Data and business rules: a short quiz they have to pass.** Small situations from this feature, with three answers to
   pick from, not definitions: "Meena may only read a visit. She adds the tag 'urgent'. What happens?" They pick, then say
   why in a sentence. After a wrong answer, explain, and ask a new question on the same idea. They pass when every idea is
   right, however many tries. When their reason shows that the rule itself is wrong, that is a finding for Siraj.
3. **Patterns, complexity, failure.** You check these and tell them each in a line or two. A new pattern goes to Siraj.

## 6. The explain page

Use the `explain-diff` skill, small mode. Let them read it alone, then ask one thing from it that has not come up yet. The
quiz they have to pass is the one in the DevX round; the page's own is there if they want it. Record what they asked.

## 7. The hand-over to Siraj

It has a public part and a private part.

**On the PR, as a comment.** Five lines Siraj can read in a minute, in the person's own words:

1. **What changes for the user**, with a picture.
2. **What I decided, and why.**
3. **What I need from you**, with my recommendation. Never a question without one.
4. **What I'm least sure about.**
5. **How to try it in two minutes.**

Under them, folded (`<details>`): the done checklist with what they saw on each line, and the three mockups with the pick.
A comment, never a file in a commit: this repository is public and a commit keeps the file for good. Write about the
feature, not the person, and leave out client data.

**For Siraj and them only.** What they asked, what was hard to understand, and the quiz answers they got wrong. Save it
beside the record in `~/explanations/` and have them send it to Siraj themselves. Not on the PR, and not on the task in
Projects, which the whole team can read.

Show them both parts first, and post only when they say yes.

## Lessons

When Siraj disagrees with a choice, or something was hard to understand, add a comment to [the lessons
issue](https://github.com/feather-tools/featherbase/issues/1873): what happened, what to do instead and why, and a link to
the PR. Add quiz questions people get wrong: the question, the wrong answer, and the explanation that worked. It is public,
so never a name, and no PR link beside a quiz mistake: the link says who it was.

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
