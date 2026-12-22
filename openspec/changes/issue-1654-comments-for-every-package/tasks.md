## 1. Conversation on a record

- [ ] 1.1 Scenarios in `comments-and-history` pass: kinds, only for yourself, threads, questions, passing on, closing. Verify `apps/server/test/scenarios/comments-and-history.test.ts`.
- [ ] 1.2 A note kept to oneself is unreadable by anyone else through every way in. Verify `apps/server/test/private-notes.test.ts`.
- [ ] 1.3 Rules of a question hold against direct edits and while acting. Verify `apps/server/test/comment-questions.test.ts`.

## 2. Being told

- [ ] 2.1 Scenarios in `notifications-email-and-webhooks` pass. Verify `apps/server/test/scenarios/conversation-notices.test.ts`.

## 3. Collected from everywhere

- [ ] 3.1 Scenarios in `questions-and-notes` pass. Verify `apps/server/test/scenarios/questions-and-notes.test.ts`.

## 4. The screens

- [ ] 4.1 The panel's drawing in the UI kit, handed its data, with stories for each state.
- [ ] 4.2 The panel reads the platform's data and replaces the Admin's comments (after #1653).
- [ ] 4.3 The panel on a package's page, Tickets first, without Tickets' internal notes.
- [ ] 4.4 The Questions And Notes page and its folded sidebar row (after #1623 and #1650).
- [ ] 4.5 Turn a comment into a ticket, offered only where Tickets is installed.
- [ ] 4.6 The promises about these screens are added to the specs, and an independent verifier checks the real screens against the agreed mockup.
