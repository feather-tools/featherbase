## ADDED Requirements

### Requirement: A card or an event is picked up anywhere on it

A board's card and a calendar's event that the person may move SHALL be picked up by dragging from anywhere on it, its name included. A click on the name, or Enter while it has the focus, SHALL open the record. Another mouse button SHALL not pick it up.

#### Scenario: Dragging an event by its name

- **WHEN** the user presses an event's name and drags it to another day
- **THEN** the event moves to that day, and its record is not opened

#### Scenario: Clicking the name

- **WHEN** the user clicks a card's or an event's name without moving it
- **THEN** its record opens and nothing is changed
