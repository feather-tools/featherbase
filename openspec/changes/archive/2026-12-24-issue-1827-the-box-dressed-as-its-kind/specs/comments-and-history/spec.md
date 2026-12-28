# comments-and-history Specification

## ADDED Requirements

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

While the user writes a question, the box SHALL say who is told when it is asked and, where it has a day it is needed by, that both people are reminded if nobody has answered by then.

#### Scenario: Asha chooses Ravi and a day

```gherkin
Given Asha is writing the question "Which supplier?" on the order "Racks"
When she chooses Ravi, and needs it by 31-Dec-2030
Then she reads "Ravi is told now. If nobody has answered by 31-Dec-2030, both of you get a reminder."
```
