# Act As

## ADDED Requirements

### Requirement: Acting leaves a person's own questions and notes alone

While acting, nobody SHALL see a note the person keeps to themselves, or answer, pass on or close a question in their name.

#### Scenario: Priya acts as Meena

```gherkin
Given Meena keeps the note "Ask for a raise" on her own row only for herself, and is asked "Is it counted?" on it
When Priya, acting as Meena, looks at the row and tries to answer the question
Then Priya sees the question and not the note
And the answer is refused, and the question stays open
```
