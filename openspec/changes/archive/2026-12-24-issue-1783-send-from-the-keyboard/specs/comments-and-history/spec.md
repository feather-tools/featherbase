# Comments and History

## ADDED Requirements

### Requirement: Send from the keyboard

The user SHALL be able to send what they are writing in a conversation with Cmd+Enter or Ctrl+Enter, from every box that has a button to send or save it, with the same result as pressing that button. Enter alone SHALL make a new line, except in a ticket's one-line title, where it sends. While people are being suggested, Enter chooses one of them and sends nothing. The keys are named beside the button.

#### Scenario: Ravi answers without leaving the keyboard

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Ravi writes an answer of two lines, "The second one" and "They deliver on Friday", and presses Ctrl+Enter
Then the question is answered, with both lines as its answer
```
