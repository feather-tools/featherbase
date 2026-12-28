# The bell (#1669): what is left to build, all in PR #1870

Delete this folder before merging. The owner asked for **one pull request** for the whole bell (28-Dec-2026). That replaces
"each step is its own pull request" in the issue. The issue's comments hold the full plan; where they differ, the later one
wins, and this page wins over all of them. The agreed screen is `mockup-the-bell.html` beside this file: open it and press things.

## Agreed by the owner

1. **Where it opens: both.** Pointing at the bell, after a short wait, shows a small card about 380 px wide: the newest five,
   a tick on each, Mark All As Read, Show All. Pressing the bell or any notice opens a side panel that stays. At its top,
   always, "Back To <the page you were on>" closes it and returns there; the cross only closes. Keyboard and touch go
   straight to the panel.
2. **Read** when opened, ticked, or by Mark All As Read, which has Undo. Hovering or opening the list marks nothing.
3. **View As:** the person's own list, to read only. Nothing can be marked. The server decides this, not the screen.
4. **Old notices are left as they are.** An empty "read" becomes "no".
5. **No grouping.** Every notice is its own row, whoever sent it. The number is the number of unread notices.
6. **A job's notice accepts `?day`**, as an action's email does.

## Steps

**1. Private notices: built.** `mandatory-access.ts`. Nothing below may weaken it.

**2. One function writes every notice.** Today four places do: `assign.ts`, `shares.ts`, `conversation.ts` (`tell`),
`app-jobs.ts` (`notifyPerson`).
- Keep the second line (`body`, today only in the email), the page, the app and the kind. New columns by migration; take the
  number when you write it, and add it to the list in `motherduck-migrations.test.ts`.
- The page address follows the sidebar rows' rule: `isSidebarAddress` / `sidebarAddressUnder` in
  `packages/shared/src/app-sidebar.ts`.
- **Keep the record apart from the words.** Today `shares.ts` puts the record's title in the sentence and `assign.ts` its Table
  and id. The name must follow a rename, and disappear with the second line when the person can no longer open the record.
- The live event goes out only after the notice is saved: `assign.ts` and `app-jobs.ts` send it too early.
- Removing an app clears the new app and page columns, or `app-removal.test.ts` fails.

**3. Read and unread.** One, all, undo. Answering or closing a question marks the notice that asked as read. Someone else's
notice answers as one that never existed. Say in the PR what "act as" may do, and why.

**4. The list**, as in the mockup, for everyone signed in: in the Admin, on the account pages, in every app, and when the
sidebar is collapsed. `NotificationBell` is in `SidebarDefaults.tsx`.
- A notice opens the page its app named; without one, the record, inside the app the person is in. The page is called what
  the app's sidebar calls it. No link when the app is off or removed, or the person can't open it.
- Records are `RecordLink`s. An app's words are plain text, so the link follows them.
- **No second way to get data:** `usePlatformRead` with `topics`, `usePlatformChange`, `usePlatform().listen` on
  `user:<their id>`; controls that change something sit in `<Writes>`; no `live` for a person. Read the head of
  `packages/ui-kit/src/platform.ts`; `Tags.tsx` is the example. A kept choice uses `useSavedChoice`.
- `app-navigation` says today that only people who can use the Admin get the bell. Change that spec.

**5. An app's action can notify**, with the same call a job has, email optional. Sent only if the action is saved, once if it is
repeated. The call says whether the email can leave the site, as `mail.leavesSite` does.

**6. The platform's own notices:** access given or refused, to whoever asked; a new request, to those who can give it. The
emails stay. Workflow approvals wait for #1659.

**7. The apps in this repository switch over.** Check #1804 first: Tickets may have moved out. For apps elsewhere, only list
in the PR what each could change.

## Ask the owner before building these

- **Emailed notices.** The Email Queue shows a System Manager the words of an email. The owner said he does not want this to
  differ from the notice itself, but has not chosen the rule. Suggested: administrators see whom, when and whether it was sent;
  only the recipient reads the subject and body; for every email. The Email Sink likewise, except sign-in invitations. See
  also #1881.
- Can a read notice be made unread again? Suggested: yes, by the same tick.
- Not part of this PR unless he says so: recording when someone creates an access token for another person.

## How it is checked

- Autopilot. Failing test first, then the code, in separate commits. Behaviour through one OpenSpec change for steps 2 to 7,
  archived on this branch before the PR is ready. `docs/TESTING.md`: every promise has one home; add to the PR's table.
- The migration is rehearsed on a restored copy (`docs/DEPLOY.md`).
- Step 4: the numbered checklist goes on the issue before the code, then a fresh agent checks the real screen, headless, desktop.
  It carries the record-link line from `CLAUDE.md`.
- A fresh agent (Fable) reviews who can read and change what, with the `feather-code-review` skill. PR #1870 has had two rounds;
  this is the third and last. After that, stop and ask.
- Merge the latest `main` often. Never rebase, force-push, queue or merge the PR.
