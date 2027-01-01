## MODIFIED Requirements

### Requirement: Be told that your answer is no longer needed

When a question is no longer needed before anybody replied, the person it is with SHALL be told once that no answer is needed, with the reason if one was given, whatever they follow or mute. Nobody is reminded about it afterwards.

#### Scenario: Asha closes her question to Ravi

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", needed by yesterday, and Ravi muted the conversation
When Asha says that the question is no longer needed: "Found it on the bill"
Then Ravi is told that no answer is needed, and why
And the daily work of the system reminds nobody
```
