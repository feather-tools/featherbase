# comments-and-history Specification

## ADDED Requirements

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
Then the question says "Answered", with Ravi's "The second one" under it
And "I agree" shows once she opens the other replies
```
