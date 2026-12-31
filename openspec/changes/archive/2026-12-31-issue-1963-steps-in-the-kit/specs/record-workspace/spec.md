## ADDED Requirements

### Requirement: The steps of a record are one list on any app's page

The platform SHALL offer one list of a record's steps, which an app can put on its page. Each step is a record of its own, opened by its name, with a tick, and room for what the app says of it. It says how many are done. Whoever may add steps types one and presses Enter, or pastes several lines for one each. One that is refused keeps its words and says why. Whoever may only look has nothing to tick or add.

#### Scenario: Three steps typed one after another

- **WHEN** someone types a step and presses Enter, three times
- **THEN** there are three steps, in that order, and the box is ready for a fourth

#### Scenario: A list pasted from a mail

- **WHEN** someone pastes four lines, each with a bullet before it, into the box
- **THEN** there are four steps, without the bullets
