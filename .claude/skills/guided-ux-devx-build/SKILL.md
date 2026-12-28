---
name: guided-ux-devx-build
description: Guide a team member from an issue to a draft PR they understand and can explain, UX first (how it feels to use), then DevX (how easy it is to maintain). They pick from mockups, agree what is stored and who may do what, write the done checklist, then Claude builds. Use when someone picks up an issue to build with Claude, or says "guide me through this issue" or "/guided-ux-devx-build". To check a change that is already made, use ux-devx-review.
---

# Guided UX and DevX build

The person decides what they can judge: what people need, what the screen looks like, what is stored, who may do what.
You do the building. What belongs in the platform, and how the code is designed, go to the maintainer, not to them.

They are learning. The aim is a change they can explain to the maintainer without your help, not a fast yes.

## How to talk

- One question per message, in plain words. No code. Explain a new term the first time.
- **Offer options.** They may never have met the question before. Give two or three real ones, each with an example and what
  it costs, say that "something else" is fine too, then ask which and why. Don't mark a favourite before they pick.
- **"Yes" or "fine" is not an answer yet.** Ask what they would tell a user about it, or show a case where it goes wrong.
- When they choose something you would not, say so once, with the reason. Then it is their choice.
- **When they are unsure, move on.** Record "I chose this, Siraj please check", with the reason for the doubt.
- Look things up yourself. Never ask them what the code or the issue can tell you.

**Keep a record as you go**, in `~/explanations/YYYY-MM-DD-<issue>-record.md`: each choice and its reason, each doubt, each
question they asked, and whatever took more than one try to explain. The hand-over is made from it.

## 1. What is this about?

Read the issue, then ask: **is something broken, or does someone need something new?**

- **Broken:** what did the person do, what did they see, and what did they expect? Make it happen on the running app and
  look at it together.
- **Something new:** who needs it, what are they trying to get done, and how do they manage today? Show them today's
  screen.

Then say it back in two or three sentences, with one example, and have them correct it.

## 2. The screen: three mockups

When there is a real choice on the screen, draw three that differ in how they work, not only in how they look. Use the
look kit (`packages/ui-kit/look-kit/README.md`), the same made-up data in all three, and a real screen around them. Skip
this for a change with nothing to choose, such as a wording fix.

Ask in this order: What do you see here, and what would you click first? Which one would you pick, and why? What would
confuse someone new?

Keep all three and the pick: they are evidence for the PR.

## 3. The building blocks

Walk one example through the chosen screen, and offer options for those that apply:

1. **What do we store?** Which table, one row for what? Draw two or three example rows. What if two people type the same
   thing differently?
2. **Who may see it, and who may change it?** Take someone who may only read the record.
3. **What goes in the activity log?** Who will want to know later who did this?
4. **Which other records does it point to?** Each one shown is a link.
5. **What if someone changes their mind,** or does it by mistake?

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

Ask them to tell you in their own words what will be built. Fix what doesn't match, then build.

## 5. The build

Follow the repository's own process (CLAUDE.md) on a branch, in autopilot. Come back only when something changes what they
agreed. Try it on the running app yourself, then **have them do every line of the done checklist** and say what they saw. Fix
and repeat until each line holds.

Only then make a second checklist, for the developer who maintains it, from Part 2 of the `ux-devx-review` skill. You check
these lines yourself, and show them what each one means on this change.

End with a draft PR that carries the brief, the three mockups with the pick, both checklists and pictures of the real screen.

## 6. The explain page

Use the `explain-diff` skill, small mode. Let them read it alone, ask what was unclear, then have them take the quiz.
Record their questions and which answers they got wrong. Explain those again another way.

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

When Siraj disagrees with a choice, or something was hard to understand, add a comment to
[the lessons issue](https://github.com/feather-tools/featherbase/issues/1873): what happened, what to do instead and why, and
a link to the PR. Add the quiz questions people get wrong too: the question, the wrong answer, and the explanation that
worked. It is public, so never a name, and no PR link beside a quiz mistake: the link says who it was. Don't change this skill for one case: Siraj reads many lessons
together, and those that repeat become a rule here or a short page for the team.
