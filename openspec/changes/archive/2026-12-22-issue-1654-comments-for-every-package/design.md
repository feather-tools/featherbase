> **Status:** these are the author's choices, made in autopilot from the answers in #1654. The owner has not been shown them one by one and can reverse any of them.

## Context

```mermaid
flowchart LR
  admin([Admin panel]) --> save[Save a comment<br/>one trigger chain]
  page([Package page panel]) --> save
  action([Package action]) --> save
  save --> rules[Conversation rules<br/>kinds, questions, threads]
  rules --> store[(Comments, passes,<br/>who follows)]
  rules --> tell[Notifications]
  lists([Questions and notes]) --> scope[Records the reader can open]
  scope --> store
```

## Decisions

### D1. A question is a comment, and its state is on the comment

The person it is with, its date and its state are columns of the comment. Rejected: a Table of questions beside comments. It would need its own access rules, and reading a comment through its record is the rule most worth having once.

### D2. An answer is an ordinary reply that says it is the answer

Answering and asking again are replies carrying what they do, saved the way every comment is saved; the state follows inside the same save. Rejected: separate calls for each. A package's action, which can already add a comment, would then not be able to answer. Only passing on and closing, which add no comment, have their own calls.

### D3. Only Me holds against System Managers

A note kept to oneself is left out for everyone else, System Managers and Administrator included, in lists, history, the deletion record, webhooks and email rules, and while someone views as or acts as its writer. Rejected: the platform's usual rule that System Managers read everything, because the choice offered is worded "Only me". Whoever can read the database itself still can.

### D4. Muting never hides your own question

The agreed menu says Muted is "told only about a question to you", and the agreed forms say the person who asked is told of the answer and both get the reminder. The two meet for a person who asked and then muted: they are still told about that question. Rejected: silence, because an answer to your own question is the thing that got buried.
