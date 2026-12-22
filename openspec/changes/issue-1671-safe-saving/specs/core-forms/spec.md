## ADDED Requirements

### Requirement: A package's form saves as safely as the Admin's

A package's page SHALL be able to edit a record through the UI kit, with nothing declared, and get what the Admin's form gives: whether the edits are saved, each field's error beside its box, a notice when someone else changed the record while edits are unsaved, a refusal instead of overwriting their change, and a question before leaving or reloading with unsaved edits. With nothing unsaved, the form SHALL show someone else's change as it happens.

#### Scenario: A Task edited on a package's page while someone else changes it

```gherkin
Given a Task of the app "other" open for editing on the app's page
When the quantity is emptied and saved
Then the quantity's box says what is wrong and the form is not saved
When a quantity is saved
Then the form says it is saved
When someone else changes the quantity while the form has nothing unsaved
Then the form shows their quantity
When the form has an unsaved quantity and someone else changes the Task
Then the form keeps the unsaved quantity and says the record was changed in another session
When the unsaved quantity is saved anyway
Then the save is refused and their quantity is kept
When the form is refreshed
Then it shows their quantity and is saved
```

#### Scenario: Leaving with unsaved edits

- **WHEN** a package's form has unsaved edits and the page is reloaded or left
- **THEN** the browser asks first; with nothing unsaved it does not
