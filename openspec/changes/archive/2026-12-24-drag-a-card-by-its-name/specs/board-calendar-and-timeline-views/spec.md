## ADDED Requirements

### Requirement: A card or an event is picked up anywhere on it

A board's card and a calendar's event that the person may move SHALL be picked up by dragging from anywhere on it, its name included. A click on the name, or Enter while it has the focus, SHALL open the record. Another mouse button SHALL not pick it up. Letting go anywhere SHALL end the drag, and Escape SHALL cancel it: letting go then moves nothing and opens nothing.

#### Scenario: Dragging an event by its name

- **WHEN** the user presses an event's name and drags it to another day
- **THEN** the event moves to that day, and its record is not opened

#### Scenario: Letting go outside the view

- **WHEN** the user drags a card and lets go below the board
- **THEN** the card is where it was, and a later click in the board moves nothing

#### Scenario: Escape while dragging

- **WHEN** the user presses Escape while dragging an event, then lets go over another day
- **THEN** the event stays on its day, and its record is not opened

#### Scenario: Clicking the name

- **WHEN** the user clicks a card's or an event's name without moving it
- **THEN** its record opens and nothing is changed
