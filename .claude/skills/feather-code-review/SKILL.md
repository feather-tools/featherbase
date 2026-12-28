---
name: feather-code-review
description: Review a change as an agent that did not build it - a branch, a PR or work in progress, on the platform or an app - for one thing, whether it is easy to change, and whether its tests prove what it promises. Use for every code or test review in Featherbase, and as the second agent in guided-ux-devx-build. For a person reviewing their own change, use ux-devx-review.
---

# feather-code-review

You did not build this, and you have not seen the reasoning of whoever did. Read the issue and the change, form your own view,
then read what the builder wrote. Two questions: **is it easy to change?** and, for each promise, **who decides this?**

**This is what we have as of now, not a standard.** Don't report a broken rule; report what it costs someone. When the change has a
better way than a rule here, say so, and offer the new wording.

## 1. Does it do what was asked?

Compare it with the issue. What is missing, and what was added that nobody asked for?

## 2. Is it easy to change?

1. **Does it already exist?** Search for the same behaviour, also under another name or written inline: a part, a list, a limit, a
   name. If it does, the fix is to tidy first and use one. Looking alike is not being alike: *if one changes, must the other
   change too?* If not, leave them apart.
2. **Does it belong here?** Would another app want this, without knowing anything about this one? Then it is the platform's.
   Otherwise it stays in the app.
3. **Can it be lifted out later?** In the app, it sits in one place, with nothing about this client inside it. Don't ask for more than
   that before a second app needs it.
4. **Is it deep?** Can someone use it from its name and a short description, without reading its inside? Does every word in it
   mean what it means elsewhere?

Try it: name one likely change, and count the places that would have to change.

## 3. Do the tests prove what it promises?

`docs/TESTING.md` has the four kinds.

1. **Write your own list of the promises** before you read the builder's. Compare: which are missing, which are tested twice, and
   which are tested by the wrong kind?
2. **Take away one rule at a time,** in a worktree of your own, and see which test notices. Start with who may see and do what. A good
   name proves nothing: a test called "can neither see nor change its tags" never tried to remove one.
3. **Read the user journey as a person would.** Is it an ordinary day, in words anyone can read?
4. **Run `pnpm test:notices`** and judge the reasons that were given. A lazy one ("needed for this feature") is a finding. When most are
   good, the notice itself is wrong: say that.

## 4. What if it goes wrong?

Slow, done twice, or done by two people at once. Someone who may not open the record. Someone who skips the screen and
asks the server.

## The report

On the PR, or to whoever asked. For each finding: where it is, what happens to whom, and the fix. Three groups:

1. **Breaks something:** wrong results, lost work, something private seen. Fix now.
2. **Costs someone later:** fix it if it is cheap, else one issue for all of them.
3. **Rare:** one line on the PR, under "Deliberately not handled".

Say what you checked and found right, and what you could not check. Length of a file or a function is not a finding. Three
rounds at most; then the person decides. The same finding for the second time, in two changes, is worth a notice or a
check: say so on [the lessons issue](https://github.com/feather-tools/featherbase/issues/1873).
