## ADDED Requirements

### Requirement: A package's form saves as safely as the Admin's

A package's page SHALL be able to edit a record through the UI kit, with nothing declared, and get the Admin's form's own parts: whether the edits are saved, each field's error beside its box, the notice when someone else changed the record, a refusal instead of overwriting their change, and a question before leaving or reloading with unsaved edits.

#### Scenario: A Task edited on a package's page while someone else changes it

```gherkin
Given a Task of the app "other" open for editing on the app's page
When the quantity is emptied and saved
Then the quantity's box says what is wrong and the form is not saved
When a quantity is saved
Then the form says it is saved
When someone else changes the quantity while the form has nothing unsaved
Then the form says the record was changed in another session and still shows its quantity
When the form is refreshed
Then it shows their quantity and is saved
When the form has an unsaved quantity and someone else changes the Task
Then the form keeps the unsaved quantity and says the record was changed in another session
When the unsaved quantity is saved anyway
Then the save is refused and their quantity is kept
When the form is refreshed and the person agrees to lose their changes
Then it shows their quantity, with nothing unsaved
```

#### Scenario: Leaving with unsaved edits

- **WHEN** a package's form has unsaved edits and the page is reloaded or left
- **THEN** the browser asks first; with nothing unsaved it does not

## MODIFIED Requirements

### Requirement: A save that arrives too late is refused

If someone else has changed a row since the user opened it, saving over that
change SHALL be refused rather than silently overwriting it, and the user's
own entered values SHALL remain in the form so nothing is lost. The form SHALL
then show the notice that the row changed elsewhere.

#### Scenario: Someone else changed it first

- **WHEN** the user tries to save a row that another person changed after the
  user opened it
- **THEN** the save is refused
- **AND** the values the user entered stay in the form
- **AND** the form says the row was changed in another session

### Requirement: See a change made while the row is open

While a row is open, the user SHALL be told when someone else has just
changed it elsewhere, and be offered a way to bring in that latest version.
A change made just after the user's own save SHALL be told too. Bringing in the
latest version while the user has unsaved edits SHALL ask first, saying they
will be lost.

#### Scenario: Notified of a change elsewhere

- **WHEN** another person saves changes to the row the user currently has
  open
- **THEN** the user sees a notice that it changed elsewhere, with a way to
  load the latest version

#### Scenario: A change made just after the user's own save

- **WHEN** another person saves the row a moment after the user saved it
- **THEN** the user sees the notice

#### Scenario: Refreshing with unsaved edits

- **WHEN** the user has unsaved edits and asks for the latest version
- **THEN** they are asked first, told their changes will be lost, and may keep editing instead
