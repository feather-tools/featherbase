# Comments and History

## Purpose

Every row can carry a running conversation and, for a Table set up to keep
one, a record of who changed what and when — so a row's history doesn't
depend on remembering or asking around.

## Requirements

### Requirement: Comment on a row

People allowed to comment on that table SHALL be able to add a comment to a
row they can open, and every comment, a note included, SHALL be visible to
anyone who can read the row, and to no one else, whatever their access to
comments in general.

#### Scenario: Add a comment

- **WHEN** a user with permission to comment on the table comments
  "Following up with the supplier" on a row
- **THEN** the comment appears there for anyone who can read the row

#### Scenario: Asha's note

```gherkin
Given Asha and Ravi can both open the order "Racks"
When Asha keeps the note "Ask for the yearly price, @ravi-1654" on "Racks"
Then Ravi sees the note on "Racks", and is told that Asha mentioned him
And someone who can't open "Racks" does not see it
```

#### Scenario: Not allowed to comment

- **WHEN** a user whose role does not allow commenting tries to comment
- **THEN** it is refused and no comment is saved

#### Scenario: A row the user cannot open

- **WHEN** a user whose role may comment, but who cannot read a row, tries to
  comment on it by naming it
- **THEN** it is refused, no comment is saved and nobody mentioned in it is
  notified

#### Scenario: Comments on someone else's row

- **WHEN** a user who may read only their own orders looks through all
  comments
- **THEN** they see the comments on their own orders and none on anyone
  else's

### Requirement: Mention someone in a comment

Writing @ followed by a person's username in a comment, or @ followed by
their full name in square brackets, SHALL name that person, if they exist;
whether they are told is in Notifications, Email and Webhooks. A full name shared by two people
notifies neither, unless their email address follows the name: choosing one of them from the list
writes it so. An email address alone is never a mention.

#### Scenario: A mention only counts for a real person

- **WHEN** the user writes "@ghost" in a comment and no user by that name
  exists
- **THEN** no notification goes out for that mention

#### Scenario: Two people share a name

- **WHEN** the user writes a full name in brackets and two people have that
  name
- **THEN** neither is notified

#### Scenario: Choose one of two people with the same name

```gherkin
Given two people called "Dev Pillai"
And Asha, who may not read people's records, writing a comment on the order "Racks"
When she chooses one of them from the people offered after an @
Then that person is notified and the other is not
And the comment reads "@Dev Pillai"
```

#### Scenario: An email address in the text

- **WHEN** the user writes "ask me at ravi@gmail.com" in a comment
- **THEN** no one is notified

### Requirement: See a row's whole history in order

For a Table set up to keep change history, the user SHALL be able to see
its comments and its edits together, in the order they happened, newest first
or oldest first as the user chooses, with each edit showing what changed from
and to.

#### Scenario: A comment and an edit side by side

- **WHEN** a row's due date is changed and someone then comments on it
- **THEN** the timeline shows the comment, then the date change under it
- **AND** with the oldest first, the date change, then the comment

#### Scenario: A Table that keeps no history

- **WHEN** a row of a Table not set up to keep history is edited and
  commented on
- **THEN** its timeline shows the comment but no edits

#### Scenario: A date change reads as days

- **WHEN** a row's start date is moved from 23-Oct-2026 to 24-Oct-2026
- **THEN** the timeline shows the change as 23-Oct-2026 → 24-Oct-2026, with no time or zone

### Requirement: History follows the row

A row's edits SHALL be visible only to someone who can open the row, and an
edit SHALL never show a change to a column hidden from them.

#### Scenario: A change to a hidden column

- **WHEN** a case's subject and its sensitive payout are changed together,
  and a user without the deeper access opens the case's history
- **THEN** they see the subject change and nothing about the payout

### Requirement: Only someone who can open the row removes its comments

A comment SHALL be removed or edited only by someone who can open the row it
is on, whatever their access to comments in general.

#### Scenario: Removing a comment on a row the user cannot open

- **WHEN** a user who may remove comments names a comment on a row they
  cannot open
- **THEN** it is refused and the comment is kept

#### Scenario: Moving a comment off a row the user cannot open

- **WHEN** a user who may edit comments moves a comment from a row they
  cannot open onto one they can
- **THEN** it is refused and the comment stays where it was

### Requirement: Say what a comment is

The user SHALL be able to mark a comment as a question, a note or a decision; anything else is a plain comment. Its writer can change this later.

#### Scenario: A decision is kept as a decision

```gherkin
Given Asha and Ravi can both open the order "Racks"
When Asha comments "We buy the cheaper racks" on "Racks" as a decision
Then Ravi sees it on "Racks" as a decision by Asha
```

### Requirement: Answer a comment in a thread

A reply SHALL sit in one thread under the comment it answers. A reply to a reply joins the same thread. A comment with replies is not deleted on its own, so a thread never loses its start.

#### Scenario: A reply to a reply

```gherkin
Given Asha commented "The racks came late" on the order "Racks" and Ravi replied "By two days"
When Asha replies "Noted" to Ravi's reply
Then "By two days" and "Noted" are both in the thread under "The racks came late", in that order
```

#### Scenario: A comment with replies

```gherkin
Given Asha commented "The racks came late" on the order "Racks" and Ravi replied "By two days"
When a System Manager deletes "The racks came late"
Then it is refused because the comment has replies, and both stay
```

### Requirement: Ask someone a question

A question SHALL name the one person it is for, and stay open until it is answered. It can only be asked of, or passed on to, someone who can open the record and comment on it. The first reply from anyone who may comment there, other than the person who asked, is its answer; what is said after that only adds to the talk.

#### Scenario: Ravi answers

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Ravi replies "The second one"
Then the question is answered, with "The second one" as its answer
```

#### Scenario: Asha adds a word to her own question

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Asha replies "For the tall racks" to her question
Then the question still waits for Ravi, with "For the tall racks" in its thread
```

#### Scenario: Someone who can't open the record

```gherkin
Given Meena can't open the order "Racks"
When Asha asks Meena "Which supplier?" on "Racks"
Then it is refused because Meena can't open it, and nothing is asked
```

### Requirement: Pass a question on

The person a question is with SHALL be able to pass it on to someone else, with a word for them. Everyone who can open the record sees who passed it to whom.

#### Scenario: Ravi passes it to Dev

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", and Dev can open "Racks"
When Ravi passes the question on to Dev with the words "You signed the bill"
Then the question is with Dev, and shows that Ravi passed it on with "You signed the bill"
```

#### Scenario: Only the person it is with passes it on

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", and Dev can open "Racks"
When Dev tries to pass the question on to Dev
Then it is refused, and the question is still with Ravi
```

### Requirement: The person who asked closes a question

Only the person who asked SHALL close an answered question, or ask again by saying what is still missing, which opens it once more.

#### Scenario: Asha is satisfied

```gherkin
Given Ravi answered Asha's question "Which supplier?" on the order "Racks"
When Asha closes the question
Then the question is closed
```

#### Scenario: The answer isn't enough

```gherkin
Given Ravi answered Asha's question "Which supplier?" on the order "Racks"
When Asha asks again "What did it cost?"
Then the question is open again with Ravi, and "What did it cost?" is in its thread
```

#### Scenario: Ravi can't close Asha's question

```gherkin
Given Ravi answered Asha's question "Which supplier?" on the order "Racks"
When Ravi tries to close the question
Then it is refused, and the question stays answered
```

### Requirement: The same conversation on an app's page and in the Admin

The platform SHALL offer one panel with a record's comments and history, which any app can put on its page. It is one conversation, wherever it is read or written. Where the Table's discussion is off, or the person may not comment, the panel shows what was said and offers no writing.

#### Scenario: A question asked on an app's page is answered in the Admin

```gherkin
Given a Task of the app "other", whose Table offers discussion
When the user asks Ravi "Is it cold enough?" on the app's page
Then the Admin's form for the Task shows the question, waiting for Ravi
When Ravi answers "Yes, since noon" in the Admin
Then the app's page shows the question as answered with "Yes, since noon"
```

#### Scenario: Discussion is switched off

```gherkin
Given a comment "Moved to shelf 4" on a Task of the app "other"
When the Table's discussion is switched off
Then the app's page still shows "Moved to shelf 4"
And it offers no way to write or reply
```

### Requirement: Read a change in words

A change to a record SHALL be read between its comments, with who made it and when: each changed column with its old and its new value, and a dash for an empty one. A person it names SHALL be named to everyone who reads it, and lead to their record only for someone who may open it. A long value SHALL show its first five lines, and the rest when asked for; an old and a new value fold apart.

#### Scenario: A change that names a person

```gherkin
Given the order "Racks" changed from Ravi to Dev
When Asha, who may not open people's records, reads its history
Then the change names Ravi and Dev, and neither name is a link
And for a System Manager both names are links
```

#### Scenario: A change to a long description

```gherkin
Given a store's short description changed to one of seven lines, and then its city from "Kochi" to "Kollam"
When the user reads its history
Then the long description is folded to five lines and offers to show more
And showing more opens all of it, and it can be folded again
And the change of city reads "Kochi → Kollam", with nothing to open
```

### Requirement: Turn a comment into a ticket

Where the Tickets app is installed, the user SHALL be able to turn a comment they can read into a ticket, if they may comment and raise tickets. The comment's words are the request, and the ticket links back to the comment. The comment then shows the ticket to everyone who may open that ticket. Where Tickets isn't installed, nothing is offered.

#### Scenario: A comment is real work

```gherkin
Given Tickets is installed, and Asha commented "The light is out. It needs an electrician." on the store "Lakeside"
When Ravi makes the ticket "The light is out" from the comment
Then the ticket is Ravi's, asks for "The light is out. It needs an electrician.", and links back to the comment
And the comment shows the ticket "The light is out", as New, to Asha
```

#### Scenario: Tickets isn't installed

```gherkin
Given Tickets is not installed, and Asha commented "The light is out" on the store "Lakeside"
When Ravi reads the comment
Then Ravi is not offered to make a ticket, and asking for one anyway is refused
```

### Requirement: Keep words that were not sent

What the user is writing on a record SHALL still be there when they come back to that record in the same browser tab, on whichever page shows its comments. That holds for a new comment and for a reply, answer or edit under one, with its kind and the person it is for. It is gone once sent, cancelled or cleared, and never appears on another record.

#### Scenario: A question waits on its record

```gherkin
Given Asha is writing the question "Which supplier?" for Ravi on the order "Racks", and has not sent it
When she opens the store "Lakeside"
Then she has nothing written there
When she goes back to "Racks"
Then the question "Which supplier?" for Ravi is there to send
```

#### Scenario: Started in an app, finished in the Admin

```gherkin
Given Asha is writing the reply "By two days" to Ravi's comment on the order "Racks" on an app's page
When she opens "Racks" in the Admin
Then the reply "By two days" is there to send
```

#### Scenario: Sent words are gone

```gherkin
Given Asha wrote "Which supplier?" on the order "Racks", left, and came back to it
When she sends it, leaves again and comes back
Then she has nothing written on "Racks"
```

### Requirement: Words that were not sent are only their writer's

Words not sent yet SHALL be shown only to the person who wrote them, until they sign out. While the user views or acts as someone else, their own words are not shown, and what they write as that person is kept apart.

#### Scenario: Ravi signs in after Asha

```gherkin
Given Asha is writing "Ask for a discount" on the order "Racks", and has not sent it
When she signs out and Ravi signs in, in the same tab
Then Ravi has nothing written on "Racks"
When Ravi signs out and Asha signs in again
Then Asha has nothing written on "Racks"
```

#### Scenario: Priya acts as Meena

```gherkin
Given Priya, who may act as Meena, is writing "Count it again" on a row both can open
When she acts as Meena
Then nothing is written on the row
When she stops acting as Meena
Then "Count it again" is there to send
```

### Requirement: An edit never replaces newer words unnoticed

If a comment's words were changed after the user began editing it, the user SHALL be told so, with the newer words in view, before they save theirs.

#### Scenario: Someone changed the comment meanwhile

```gherkin
Given Asha is changing her comment "Ten racks" on the order "Racks" to "Twelve racks", and has not saved it
And a System Manager changed the comment to "Eleven racks" while she was on another record
When she goes back to "Racks"
Then she sees "Eleven racks", her own "Twelve racks" still to save, and that the comment was changed
```

### Requirement: Send from the keyboard

The user SHALL be able to send what they are writing in a conversation with Cmd+Enter or Ctrl+Enter, from every box that has a button to send or save it, with the same result as pressing that button. Enter alone SHALL make a new line, except in a ticket's one-line title, where it sends. While people are being suggested, Enter chooses one of them and sends nothing. The keys are named beside the button.

#### Scenario: Ravi answers without leaving the keyboard

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Ravi writes an answer of two lines, "The second one" and "They deliver on Friday", and presses Ctrl+Enter
Then the question is answered, with both lines as its answer
```

### Requirement: Close a question that no longer matters

The person who asked SHALL be able to say that their question is no longer needed while it still waits for an answer, and why if they like. Nobody else can. The question then shows as no longer needed, with the reason under it for everyone who can open the record, and it no longer waits for anybody. If somebody replied in the meantime it stays, so that no answer goes unread.

#### Scenario: Asha found it out herself

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Asha says that it is no longer needed: "Found it on the bill"
Then the question is no longer needed, and "Found it on the bill" is under it
And no question waits for Ravi
```

#### Scenario: Ravi can't close a question he was asked

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Ravi tries to say that it is no longer needed: "Not mine"
Then it is refused, and the question still waits for Ravi
```

#### Scenario: Ravi answered first

```gherkin
Given Asha is saying why her question "Which supplier?" to Ravi on the order "Racks" is no longer needed
And Ravi answers "The second one"
When Asha says that it is no longer needed
Then it is refused because somebody has replied, and her words are still there
```

### Requirement: Read the history by day

A record's history SHALL be grouped by day, on the reader's own clock, each day under its date and each entry beside its time. The year is said only when it isn't the current one. Changes one person makes one after another in a day SHALL name them once.

#### Scenario: What happened on a certain day

```gherkin
Given Meena raised the store "Lakeside" on 30-Dec-2025, and changed its status and then its city on the day before today
When the user reads its history
Then the day before today is headed "Yesterday" and comes before "Tuesday, 30-Dec-2025"
And under "Yesterday" Meena is named once, above both changes, the city first
And each change has its time beside it, and no date
```

### Requirement: Choose how the history reads

The user SHALL be able to choose the order, whether the days are folded, and which side the times are on; it starts with the newest first and every day open, and the choice is remembered for the person. A folded day SHALL say what happened in it, and whether a question there still waits for an answer. Nothing being written is lost by any of these, and a link to a comment SHALL open the day it is in.

#### Scenario: Fold the days that are over

```gherkin
Given the store "Lakeside" has a question to Ravi from 30-Dec-2025, still open, and a change made today
When the user folds the days
Then today stays open
And "Tuesday, 30-Dec-2025" shows "1 question waiting" and not the question
And opening that day shows the question, and Ravi can still answer it
```

#### Scenario: The choice is remembered

```gherkin
Given the user chose to read the oldest first
When the user opens the history of another record
Then the oldest day comes first, and the box to write in is at the end
```

#### Scenario: A link into a folded day

```gherkin
Given the user keeps the days folded, and the store "Lakeside" has a comment "It jams" from 30-Dec-2025 and a change made today
When the user follows a link to "It jams"
Then "Tuesday, 30-Dec-2025" is open and shows "It jams"
```

### Requirement: Look at one kind of entry alone

The user SHALL be able to look at a history's questions, notes, decisions or changes alone. While anything is hidden the history SHALL say so, and it starts with everything again the next time it is opened. Posting a comment of a hidden kind SHALL show everything again.

#### Scenario: Only the questions

```gherkin
Given the store "Lakeside" has a comment "It jams" and a question "Since when?"
When the user looks at its questions alone
Then the history says it shows only questions, and "It jams" is not in it
When the user opens the history again
Then it shows everything
```

#### Scenario: What Asha posts is seen

```gherkin
Given Asha looks at the notes of the order "Racks" alone
When she posts the comment "They arrived"
Then "They arrived" is in the history, which shows everything again
```

### Requirement: See where a question stands

A question SHALL say, beside whom it is for, where it stands: that it waits for the user, or for someone else, with the day it is needed by; that it was answered; or that it is closed. A waiting question that is past its day says it is overdue.

#### Scenario: A question waits for Ravi

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", needed by 31-Dec-2030
When Ravi and Meena read "Racks"
Then Ravi sees "Waiting for you, by 31-Dec-2030" with Reply under the question
And Meena sees "Waiting for Ravi, by 31-Dec-2030"
```

#### Scenario: Ravi has answered

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", Ravi replied "The second one" and Meena added "I agree"
When Meena reads "Racks"
Then the question says "Replied", with Ravi's "The second one" under it
And "I agree" shows once she opens the other replies
```

### Requirement: Write in a box that shows what it will be

The box to write in SHALL be one line until the user writes or chooses a kind. Open, it looks like the comment, question, note or decision being written, and its button says what it will do. Words already written stay when the kind is changed. Once sent or cancelled, the box is one line again.

#### Scenario: Asha's words become a decision

```gherkin
Given Asha is writing the comment "We buy the tall racks" on the order "Racks"
When she chooses Decision and presses Record Decision
Then "We buy the tall racks" is a decision on "Racks"
And the box to write in is one line again
```

### Requirement: Know what a question will do before asking it

While the user writes a question, the box SHALL say who is told when it is asked and, where it has a day it is needed by, that both people are reminded if nobody has answered by then. A question SHALL NOT be asked with a day that has passed.

#### Scenario: Asha chooses Ravi and a day

```gherkin
Given Asha is writing the question "Which supplier?" on the order "Racks"
When she chooses Ravi, and needs it by 31-Dec-2030
Then she reads "Ravi is told now. If nobody has answered by 31-Dec-2030, both of you get a reminder."
```

#### Scenario: A day that has passed

```gherkin
Given Asha is writing the question "Which supplier?" to Ravi on the order "Racks"
When she needs it by yesterday, and asks it
Then she reads "That day has passed. Choose today or a later day."
And the question is not on "Racks"
```

### Requirement: Attach files where people comment

Whoever may add a file to a record SHALL be able to drop it anywhere on the record's comments and history, paste it into the box to write in, or pick it there. The file SHALL be on the record at once, and the box SHALL open to write about it. The comment then sent SHALL show the files it is about. A comment SHALL name only files on its own record, and only its writer changes which.

#### Scenario: Asha comments on a file she drops

```gherkin
Given Asha has the order "Racks" open
When she drops "quote.txt" on its comments and history, and posts "The price is final"
Then "quote.txt" is one of the files of "Racks"
And "The price is final" shows "quote.txt" under it
And looking at the files alone still shows it
```

### Requirement: Files are part of the history

A file on a record that no comment is about SHALL be in its history, with who attached it and when, for everyone who may see the file. The user SHALL be able to look at the files alone, with the comments about them.

#### Scenario: Asha leaves a file without a comment

```gherkin
Given Asha has the order "Racks" open, with the comment "Which supplier?"
When she drops "quote.txt" on its comments and history, and writes nothing
Then the history says that Asha attached "quote.txt"
And looking at the files alone leaves out "Which supplier?"
```

### Requirement: Look at one person's entries alone

The user SHALL be able to look at what one person did in a history: what they wrote, changed and attached, and the threads they replied in. The people offered SHALL be those who did something there, the user themselves first, as Me. It SHALL work together with looking at one kind of entry. While anyone's entries are hidden the history SHALL say whose are shown, and it starts with everyone's again the next time it is opened.

#### Scenario: Meena looks at what she did

```gherkin
Given Ravi changed the city of the store "Lakeside", and Meena commented "It jams" on it
When Meena looks at what she did there
Then the history says it shows only what she did, with "It jams" and without the change
When she shows everything again
Then the change is there too
```

### Requirement: Edit a comment as it was written

Whoever may write comments SHALL edit their own, with nothing more to grant, in the box it was written in, with all it offers: its kind, its words, its files and, for a question, whom it is for and by when. A comment may become a question, which tells the person it is for. Once somebody has answered a question or passed it on, only its words and files change. A reply stays a reply.

#### Scenario: A comment becomes a question

```gherkin
Given Asha commented "Which supplier?" on the order "Racks"
When she edits it into a question for Ravi, needed by 5-Jan-2099
Then the question waits for Ravi, and he is told once
```

#### Scenario: A question for the wrong person

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", and Dev can open "Racks"
When she edits it to be for Dev
Then the question waits for Dev and no longer for Ravi
```

#### Scenario: A question Ravi has answered

```gherkin
Given Ravi answered Asha's question "Which supplier?" on the order "Racks"
When Asha tries to make it a note
Then it is refused because Ravi has answered, and the question and its answer stay
```

### Requirement: Delete one's own comment

Whoever may write comments SHALL delete their own, replies too, from its menu, after being asked once, with nothing more to grant. Nobody deletes another's without a grant for that. One with replies stays and says why, and so does the answer to a question marked as answered.

#### Scenario: Asha takes her comment back

```gherkin
Given Asha, who may only read and write comments, commented "Wrong order" on the order "Racks"
When she deletes the comment
Then nobody sees "Wrong order" on "Racks"
```

#### Scenario: Ravi can't delete what Asha wrote

```gherkin
Given Asha, who may only read and write comments, commented "Wrong order" on the order "Racks"
When Ravi reads "Racks"
Then he is not offered to delete or edit "Wrong order"
```

### Requirement: A comment changed or deleted leaves a mark

Nothing about a comment SHALL change unseen. One whose words or kind were changed SHALL say beside it that it was edited, and when. The record's history SHALL say who edited it, with the words it had, and who deleted one, without its words. A question taken back before anybody answered, by deleting it, making it something else or asking another person, SHALL tell the person who was asked, and a notice of it they have not read SHALL go.

#### Scenario: A decision is reworded

```gherkin
Given Asha decided "Cheaper racks from A" on the order "Racks"
When she edits it to "Dearer racks from B"
Then the decision says it was edited, and the history of "Racks" says Asha edited a decision that said "Cheaper racks from A"
```

#### Scenario: A note is deleted

```gherkin
Given Asha noted "The supplier rang" on the order "Racks"
When she deletes the note
Then the history of "Racks" says Asha deleted a note, and "The supplier rang" is nowhere on "Racks"
```

#### Scenario: A question is taken back

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When she deletes the question
Then Ravi is told that Asha no longer needs an answer from him, and no notice says she has a question for him
```
