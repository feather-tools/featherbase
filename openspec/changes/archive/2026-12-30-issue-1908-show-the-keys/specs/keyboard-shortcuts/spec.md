## ADDED Requirements

### Requirement: The keys that finish a text are shown

While the user is in a text box whose keys would press a button, the keys SHALL be shown beside that button with what it does, on every page, with nothing to set up. They SHALL be drawn only where there is empty room, and never cover or move anything; without room the button's tooltip SHALL say them. They SHALL NOT be shown while the button is greyed out, where Enter alone does the same, or on a touch screen.

#### Scenario: The keys stand beside the button they press

```gherkin
Given a box with "Cancel" and "Raise Ticket" in a line under it, and room before them
When Asha starts to write in the box
Then "Ctrl+Enter to raise ticket" stands in that line, before "Cancel"
And a screen reader hears the keys with "Raise Ticket"
```

#### Scenario: There is no room for them

```gherkin
Given a box whose button "Save" has other things on every side
When Asha starts to write in the box
Then nothing is drawn over them, and the tooltip of "Save" says the keys
```

#### Scenario: They come when the button can be pressed

```gherkin
Given a box whose button "Save" is greyed out until something is written
When Asha is in the box and "Save" can be pressed
Then the keys are shown, which they were not before
```

#### Scenario: Enter alone does the same

```gherkin
Given a form of one line with the button "Find"
When Asha is in its box
Then no keys are shown
```

#### Scenario: A touch screen has no such keys

```gherkin
Given a touch screen, and a box with the button "Save"
When Asha starts to write in the box
Then no keys are shown
```

#### Scenario: Asha writes a new ticket

- **GIVEN** Asha raises a ticket in Tickets, an app that sets nothing up for this
- **WHEN** she writes what she needs
- **THEN** "Ctrl+Enter to raise ticket" stands in the line of the button Raise Ticket
