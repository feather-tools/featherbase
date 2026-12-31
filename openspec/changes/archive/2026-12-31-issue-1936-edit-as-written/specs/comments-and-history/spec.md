## MODIFIED Requirements

### Requirement: Say what a comment is

The user SHALL be able to mark a comment as a question, a note or a decision; anything else is a plain comment. Its writer can change this later.

#### Scenario: A decision is kept as a decision

```gherkin
Given Asha and Ravi can both open the order "Racks"
When Asha comments "We buy the cheaper racks" on "Racks" as a decision
Then Ravi sees it on "Racks" as a decision by Asha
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

## ADDED Requirements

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

Whoever may write comments SHALL delete their own, replies too, from its menu, after being asked once, with nothing more to grant. Nobody deletes another's without a grant for that. One with replies stays and says why, and so does the answer to a question marked as answered. One edited before goes with the history of its edits.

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
