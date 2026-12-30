## ADDED Requirements

### Requirement: Save or send from any text box

In any text box, Cmd+Enter or Ctrl+Enter SHALL press the button that saves or sends what is written there: in the Admin, in every app, and on pages made in Featherbase, with nothing to set up. Whatever stops the button SHALL stop the keys too. A box that already has a use for the keys, such as choosing from an open list, SHALL keep it.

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

### Requirement: The keys never press another box's button

Cmd+Enter SHALL press only a button that belongs to the box being written in. Where there is none, or it is not clear which one is meant, nothing SHALL be pressed; a long text SHALL then be left, so that one that saves when it is left is saved. A screen SHALL be able to name the button.

#### Scenario: A half-written comment under the text being changed

```gherkin
Given a comment is half written under a description that is saved when it is left
When Meena changes the description and presses Ctrl+Enter
Then the description is saved and the comment is not sent
```
