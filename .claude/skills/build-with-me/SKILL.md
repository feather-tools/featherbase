---
name: build-with-me
description: Take a team member from an issue to a draft PR they understand and can explain - what the issue is, three mockups to pick from, the building blocks, a one-page brief, the build, the explain page and a hand-over to the maintainer. Use when someone picks up an issue to build with Claude, or says "build this with me" or "/build-with-me". Not for reviewing a finished PR (ux-devx-review).
---

# Build with me

The person decides what they can judge: what people need, what the screen looks like, what is stored, who may do what.
You do the building. What belongs in the platform, and how the code is designed, go to the maintainer, not to them.

They are learning. The aim is a change they can explain to the maintainer without your help, not a fast yes.

## How to talk

- One question per message, in plain words. No code. Explain a new term the first time.
- **Ask first, options second.** Let them answer in their own words. If they are stuck, give two or three options with what
  each one costs, then ask which and why.
- **"Yes" or "fine" is not an answer yet.** Ask what they would tell a user about it, or show a case where it goes wrong.
- When they choose something you would not, say so once, with the reason. Then it is their choice.
- **When they are unsure, move on.** Record "I chose this, Siraj please check", with the reason for the doubt.
- Look things up yourself. Never ask them what the code or the issue can tell you.

**Keep a record as you go**, in `~/explanations/YYYY-MM-DD-<issue>-record.md`, not in the repository: it is public, and this
is about a person. Write down each choice and its reason, each doubt, each question they asked, and whatever took more
than one try to explain.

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

Walk one example through the chosen screen, and ask only those that apply:

1. **What do we store?** Which table, one row for what? Draw two or three example rows. What if two people type the same
   thing differently?
2. **Who may see it, and who may change it?** Take someone who may only read the record.
3. **What goes in the activity log?** Who will want to know later who did this?
4. **Which other records does it point to?** Each one shown is a link.
5. **What if someone changes their mind,** or does it by mistake?

How it behaves when it is slow, empty, refused, used by many at once or on a large table is yours to work out. Tell them
only what a user would notice, and ask only if it changes the screen.

## 4. The brief

One page they could read out in two minutes: what this is about, the picked mockup, the building blocks in a line each,
and three to six "done when" lines a person can check on the screen. Add **For Siraj**: their doubts, and what you met
about design or what belongs in the platform, each with your recommendation.

Ask them to tell you in their own words what will be built. Fix what doesn't match, then build.

## 5. The build

Follow the repository's own process (CLAUDE.md) on a branch, in autopilot. Come back only when something changes what they
agreed. Try it on the running app yourself, then have them do each "done when" line. End with a draft PR that carries the
brief, the three mockups with the pick, and pictures of the real screen.

## 6. The explain page

Use the `explain-diff` skill, small mode. Let them read it alone, ask what was unclear, then have them take the quiz.
Record their questions and which answers they got wrong. Explain those again another way.

## 7. The hand-over to Siraj

One page, in this order:

1. What changes for people, with a picture.
2. **What you need to decide**, each with a recommendation.
3. What they chose and why, with the three mockups, and where they were unsure.
4. What they asked, what was hard to understand, and the quiz answers they got wrong. This part stays out of the PR.
5. How to try it in two minutes.

When Siraj disagrees with a choice, add the reason to this skill as a rule, in a line. When a second person is confused by
the same thing, propose a short page that explains it.
