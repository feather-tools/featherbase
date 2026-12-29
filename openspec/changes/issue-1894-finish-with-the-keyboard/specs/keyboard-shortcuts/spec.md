## ADDED Requirements

### Requirement: Save or send from any text box

In any text box, Cmd+Enter or Ctrl+Enter SHALL press the button that saves or sends what is written there: in the Admin, in every app, and on pages made in Featherbase, with nothing to set up. Whatever stops the button SHALL stop the keys too. A button that belongs to another box SHALL NOT be pressed. Where a box has no such button, or it is not clear which one is meant, nothing SHALL be pressed; a long text SHALL then be left, so that one that saves when it is left is saved. A box that already has a use for the keys, such as choosing from an open list, SHALL keep it. A screen SHALL be able to name the button where another would be found.

#### Scenario: Meena saves a record without the mouse

```gherkin
Given Meena is writing in a long text of a record
When Meena presses Ctrl+Enter
Then the record is saved
```

#### Scenario: Asha looks up how to send

```gherkin
When Asha opens the list of keyboard shortcuts
Then it says which keys save or send what she is writing
```
