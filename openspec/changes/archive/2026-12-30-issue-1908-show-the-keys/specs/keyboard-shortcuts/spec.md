## ADDED Requirements

### Requirement: The keys that finish a text are shown

While the user is in a text box whose keys would press a button, the keys SHALL be shown beside that button with what it does, on every page, with nothing to set up. They SHALL be drawn only where there is empty room, and never cover or move anything; without room the button's tooltip SHALL say them. They SHALL NOT be shown while the button is greyed out, where Enter alone does the same, or on a touch screen.

#### Scenario: Asha writes a new ticket

- **GIVEN** Asha raises a ticket in Tickets, an app that sets nothing up for this
- **WHEN** she writes what she needs
- **THEN** "Ctrl+Enter to raise ticket" stands in the line of the button Raise Ticket
