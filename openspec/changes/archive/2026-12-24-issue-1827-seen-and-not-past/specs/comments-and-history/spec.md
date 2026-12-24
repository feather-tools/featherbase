# comments-and-history Specification

## MODIFIED Requirements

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
