# Notifications, Email and Webhooks

## Purpose

Featherbase can tell people and other systems when something happens to a
row — by email, by an in-app notification, or by calling another system's own
URL — and can escalate when a deadline passes with nothing done.

## Requirements

### Requirement: Email people when a row matches a rule

An email rule SHALL email its recipient whenever its chosen event happens to
a row and, if the rule names a condition, only when the row currently matches
it — not on every later save while it keeps matching.

The row a rule reads, and the row another system is sent, SHALL carry its
Lookup and Count columns, worked out as the person who made the change reads
them, whatever kind of change it was.

#### Scenario: Notify on a matching submit

- **WHEN** a rule emails a manager whenever a High-priority request is
  submitted, and a High-priority request is submitted
- **THEN** the manager gets an email about it

#### Scenario: A rule doesn't re-fire while the row keeps matching

- **WHEN** a row already matches a rule's condition and is saved again
  without leaving that condition
- **THEN** no further email goes out for that rule; it only fires again the
  next time the row moves into the matching value

#### Scenario: A workflow action counts as a change

- **WHEN** a rule emails someone whenever a ticket becomes Closed, and the
  user closes a ticket by taking a workflow action
- **THEN** the rule's email goes out

### Requirement: Address an email from the row itself

A rule's recipient, subject and message SHALL be able to include details from
the row, so one rule can email each row's own contact. A rule whose recipient
comes out empty for a row sends nothing for it.

#### Scenario: Email the person who raised the ticket

- **WHEN** a rule emails whoever is named in a ticket's raised-by field and a
  ticket naming a customer's address is saved
- **THEN** that customer's address receives the email

#### Scenario: No address on the row

- **WHEN** the same rule matches a ticket whose raised-by field is empty
- **THEN** no email is sent for that ticket

### Requirement: Email is sent in the background, once each

Email SHALL be queued and delivered in the background, so the action that
caused it doesn't wait, and each message SHALL be delivered exactly once.

#### Scenario: Send a queued email

- **WHEN** an email is queued and the background worker runs, even twice
- **THEN** the recipient receives one copy

### Requirement: Attach a row as a PDF

An email about a row SHALL be able to carry that row as a PDF.

#### Scenario: Email an invoice

- **WHEN** an email about an invoice is sent with the PDF option on
- **THEN** it arrives with a PDF attached whose text shows the invoice's
  details

### Requirement: Get notified when a row is assigned to you

Assigning a row to someone SHALL leave them an in-app notification linking
back to the row, and their unread count updates without reloading the page.

#### Scenario: Assign a row

- **WHEN** a user assigns a task row to a teammate
- **THEN** the teammate gets a notification linking to that row and their
  unread count goes up

### Requirement: Get notified when you're mentioned in a comment

Mentioning someone by name in a comment SHALL leave them an in-app
notification linking back to the row, and their unread count updates without
reloading the page. It does not when that person muted the row's
conversation.

#### Scenario: Mention someone in a comment

- **WHEN** a user mentions a teammate by name in a comment on a row
- **THEN** that teammate gets a notification about the mention

### Requirement: Call another system when something happens

A webhook SHALL call its configured URL with the row's current data whenever
its chosen event happens, signed so the receiving system can verify the call
came from Featherbase.

#### Scenario: Notify another system on submit

- **WHEN** a webhook is set up for a Table's submit event and a row is
  submitted
- **THEN** the webhook's URL receives the row's data along with a signature
  proving it came from Featherbase

#### Scenario: Only the chosen event

- **WHEN** a webhook is set up for a Table's edit event and a new row is
  created
- **THEN** the webhook's URL is not called

### Requirement: A failed webhook delivery is retried, not lost

If a webhook call fails or the receiving system doesn't confirm it,
Featherbase SHALL try delivering it again automatically, up to a limited
number of attempts.

#### Scenario: Retry after a failure

- **WHEN** a webhook's endpoint is briefly unreachable when it's called
- **THEN** Featherbase tries delivering it again rather than giving up after
  the first failure

### Requirement: Deadlines follow priority

A Table with a service level promise SHALL give each new row a response
deadline and a resolution deadline from the promise for its priority, and
mark it On Track. A priority the promise doesn't cover gets no deadline.

#### Scenario: A high-priority request

- **WHEN** the user creates a High-priority request and the promise is one
  hour to respond and four to resolve
- **THEN** the request is due a response in about an hour and a resolution
  in about four, and is On Track

#### Scenario: A priority with no promise

- **WHEN** the user creates a request whose priority the promise doesn't
  list
- **THEN** it gets no deadlines

### Requirement: Escalate a deadline nobody met

A Table's rows can carry a response and resolution deadline set from their
priority. A row still open past its resolution deadline SHALL be marked
overdue and emailed to whoever holds the escalation role, once per breach.

#### Scenario: A missed deadline is escalated

- **WHEN** a High-priority request passes its resolution deadline while still
  open
- **THEN** it is marked Overdue and the holders of the escalation role are
  emailed about it
- **AND** it is not escalated again for the same breach

#### Scenario: A resolved request is left alone

- **WHEN** a request passes its resolution deadline after reaching a state
  the promise counts as fulfilled
- **THEN** it is not marked Overdue and no one is emailed

#### Scenario: No escalation role

- **WHEN** a request passes its deadline and the promise names no escalation
  role
- **THEN** it is marked Overdue and no email is sent

### Requirement: Email reaches people's real inboxes

Once an administrator connects the organisation's mail server, every email
Featherbase sends SHALL go to the recipient's real inbox, over an encrypted
connection. Until then, email stays in a local mailbox for testing.

#### Scenario: A password reset reaches the inbox

- **WHEN** the mail server is connected and the user asks to reset their
  password
- **THEN** the reset link arrives in their own inbox

#### Scenario: A report arrives with its file

- **WHEN** the mail server is connected and an email with a file attached is
  sent
- **THEN** it arrives in the recipient's inbox with the file attached

### Requirement: A failed email is recorded, not lost

When the mail server refuses or cannot be reached, Featherbase SHALL record
the failure for the administrator without the recipient's address or the
message itself. A password reset still answers the same way, so nobody can
use it to find out which accounts exist.

#### Scenario: The mail server is down during a password reset

- **WHEN** the mail server cannot be reached and the user asks to reset their
  password
- **THEN** they see the usual confirmation, and the administrator finds the
  failed send in the server's log

### Requirement: A failed email shows as a failed job

An email that cannot be sent SHALL show as a failed background job, with the
reason, once it will not be tried again. An administrator who retries that
job SHALL get the email sent, once.

#### Scenario: The mail server refuses an email

- **WHEN** the mail server refuses a queued email for good
- **THEN** the administrator's list of background jobs shows its job as
  failed, with the mail server's reason, and it is not tried again on its own

#### Scenario: Retry after fixing the mail server

- **WHEN** the administrator fixes the mail server and retries that failed job
- **THEN** the email is sent, once, and the job shows as done

### Requirement: Nothing sent out carries a sensitive column

A webhook call and a rule's email SHALL leave out every sensitive column,
on the row and in its line items, because whoever receives them is not
known to have the deeper access. A rule may still match on a sensitive
column, or take its recipient's address from one, since neither puts the
value in the email.

#### Scenario: A payslip webhook

- **WHEN** a webhook is set up for payslips and a payslip with a sensitive
  salary is saved
- **THEN** the receiving system gets the payslip without the salary

#### Scenario: A rule email that mentions a sensitive column

- **WHEN** a rule's message includes a payslip's sensitive salary and the
  rule fires
- **THEN** the email goes out with that part left empty

### Requirement: Be told about a question you are part of

A question SHALL tell the person it is for when it is asked, passed to them or asked again, and tell the person who asked when it is answered. Muting the record's conversation hides neither.

#### Scenario: Ravi is asked, Asha is answered

```gherkin
Given Ravi muted the conversation on the order "Racks"
When Asha asks Ravi "Which supplier?" on "Racks" and Ravi answers it
Then Ravi was told that Asha has a question for him
And Asha was told that Ravi answered her question
```

#### Scenario: Asha is answered on a record she muted

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", and then muted its conversation
When Dev comments "They arrived, @asha-1654" on "Racks" and Ravi answers the question
Then Asha is told that Ravi answered her question, and nothing about Dev's comment
```

### Requirement: One reminder when nobody answered by the date

A question can say when its answer is needed. Once that day has passed without an answer, the person who asked and the person it is with SHALL each get one reminder.

#### Scenario: The day passes

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", needed by yesterday, and nobody answered
When the daily work of the system runs twice
Then Asha and Ravi each have one reminder about it
```

#### Scenario: Answered in time

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", needed by yesterday, and Ravi answered
When the daily work of the system runs twice
Then nobody is reminded
```

### Requirement: Choose how much a conversation tells you

The user SHALL be able to follow a record's conversation (told about every comment), hear only when named, or mute it (told only about questions they asked or were asked, reminders included). They follow it by themselves once they comment on it; otherwise they hear only when named. Someone who follows a record, or has a question on it, and can no longer open it is told nothing.

#### Scenario: Ravi follows once he comments

```gherkin
Given Ravi commented on the order "Racks"
When Asha comments "They arrived" on "Racks"
Then Ravi is told, once, that Asha commented
```

#### Scenario: Ravi mutes it

```gherkin
Given Ravi commented on the order "Racks" and then muted its conversation
When Asha comments "They arrived, @ravi-1654" on "Racks"
Then Ravi is told nothing
```

#### Scenario: Commenting keeps Ravi's own choice

```gherkin
Given Ravi muted the conversation on the order "Racks"
When Ravi comments "Seen" on "Racks"
Then its conversation is still muted for him
```

#### Scenario: Ravi can no longer open the record

```gherkin
Given Ravi commented on the order "Racks", and can no longer open it
When Asha comments "They arrived" on "Racks"
Then Ravi is told nothing
```

### Requirement: Be told that your answer is no longer needed

When a question is closed before it was answered, the person it is with SHALL be told once that no answer is needed, with the reason if one was given, whatever they follow or mute. Nobody is reminded about it afterwards.

#### Scenario: Asha closes her question to Ravi

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", needed by yesterday, and Ravi muted the conversation
When Asha closes the question, saying "Found it on the bill"
Then Ravi is told that no answer is needed, and why
And the daily work of the system reminds nobody
```

### Requirement: An email that was only stored is not called sent

While no mail server is connected, an email stays inside Featherbase and reaches nobody. The Email Queue SHALL then
show it as stored, not sent. Connecting a mail server later SHALL NOT send it: what it says may no longer be true
(#1829).

#### Scenario: No mail server is connected

- **WHEN** an email is queued on a site with no mail server and the background worker runs
- **THEN** the Email Queue shows it as "Stored, not sent", and the Email Sink holds it

#### Scenario: A mail server is connected later

- **WHEN** an administrator connects a mail server after an email was only stored
- **THEN** the stored email is not sent, and the next email reads "Sent"

### Requirement: Only you read your notices

A notice SHALL be there only for the person it is for. No role is an exception: to anyone else, the Administrator included, another person's notice SHALL answer as one that does not exist. The record of what an app's job did SHALL say whom it told, not what. A tester viewing as the person SHALL see their notices and change none.

#### Scenario: An administrator looks for Ravi's notices

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When a System Manager and the Administrator list, count and open the notices
Then neither finds Ravi's notice
And opening it by its id answers as an id that was never there
And Ravi's own unread count is 1
```

#### Scenario: An assistant with an administrator's access

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When a System Manager's assistant asks for the notices
Then it is given none of Ravi's
```

#### Scenario: A tester views as Ravi

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When a tester viewing as Ravi opens the notices and marks all as read
Then the tester reads Ravi's notice, and the marking is refused
And Ravi's notice is still unread
```

### Requirement: See your notices from any page

Everyone signed in SHALL be able to look at their newest notices, and open all of them, from any page of any app. Each notice is listed on its own, newest first, and the number on the bell is the number of unread ones. Looking marks nothing as read.

#### Scenario: Ravi looks at his notices

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", and Dev shared the order "Shelves" with him
When Ravi opens his notices
Then he reads that Dev shared "Shelves" with him, and before it that Asha asked him a question on "Racks"
And the bell still says 2
```

### Requirement: A notice names its record as the reader may see it

A notice about a record SHALL call it by its name today. Once the reader can no longer open the record, its name and the notice's second line SHALL be left out.

#### Scenario: The order is renamed

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When the order "Racks" is renamed "Tall Racks"
Then Ravi's notice is about "Tall Racks"
```

#### Scenario: Ravi can no longer open the order

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", then closed the question, saying "Found it on the bill"
When Ravi can no longer open the order
Then his notices say so, and say neither "Racks" nor "Found it on the bill"
```

### Requirement: A notice opens what it is about

A notice SHALL open the page its app named or, without one, the record, in the app the user is in. It SHALL be no link where the user can't open that page or record, or its app is off or removed.

#### Scenario: A notice names a page of its app

```gherkin
Given the app Shifts told Ravi "Nothing running since 9:00 am", naming its page "My Day"
When Ravi opens his notices
Then the notice links to "My Day"
And once Shifts is switched off, the notice is still there and links to nothing
```

### Requirement: Mark notices as read

A notice SHALL become read when the user opens it or marks it, or marks all of them, and marking all can be undone. Answering or closing a question SHALL mark the notices that asked it as read.

#### Scenario: Ravi marks all, then takes it back

```gherkin
Given Ravi has 3 unread notices and 1 he has read
When Ravi marks all as read, and then undoes it
Then the same 3 are unread again
```

#### Scenario: Ravi answers

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Ravi answers it
Then his notice about the question is read
```

#### Scenario: Asha tries Ravi's notice

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Asha marks Ravi's notice as read
Then she is answered as for a notice that never existed
And Ravi's notice is still unread
```

### Requirement: An app tells a person

An app SHALL be able to tell a person something, from what a user does in it or from its scheduled work, in the bell and by email if it asks. A user's step in an app SHALL tell nobody unless it is saved, and once if it is repeated. The app SHALL learn whether the email could reach the person, so that it never says so falsely.

#### Scenario: Asha approves Ravi's swap

```gherkin
Given Asha uses the app Shifts, on a site with no mail server
When Asha approves Ravi's swap, and her browser sends that twice
Then Ravi has one notice from Asha, and Shifts learned that no email reached him
```

#### Scenario: The approval is not saved

```gherkin
Given Asha uses the app Shifts
When Asha approves Ravi's swap and Shifts refuses it at the last moment
Then Ravi has no notice and no email
```

### Requirement: Be told about access

Someone who asked for access to an app SHALL be told when they can open it, or that their request was declined. Everyone who can give that access SHALL be told of a new request.

#### Scenario: Ravi is given access

```gherkin
Given Ravi asked for access to the app Shifts
When an administrator gives him access
Then the administrator was told that Ravi asked
And Ravi is told that he can open Shifts, with a link to it
```

#### Scenario: Ravi is declined

```gherkin
Given Ravi asked for access to the app Shifts
When an administrator declines, saying "Not his work"
Then Ravi is told that his request was declined, and not why
```

### Requirement: Nothing is sent for a change that was undone

When a change to a row is one step of a larger action, what follows the change (an email a rule sends, a call to another system) SHALL wait until the whole action is saved, and SHALL NOT happen when the action fails.

#### Scenario: An approval inside a larger action that fails

```gherkin
Given an expense claim waiting for approval
And another system is called whenever an expense claim changes
When the claim is approved as one step of a larger action whose next step fails
Then the claim is still waiting for approval
And the other system is not called
```

#### Scenario: An approval inside a larger action that is saved

```gherkin
Given an expense claim waiting for approval
And another system is called whenever an expense claim changes
When the claim is approved as one step of a larger action that is saved
Then the claim is approved
And the other system is called once
```
