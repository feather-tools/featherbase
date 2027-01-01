# Usable on Any Device

## ADDED Requirements

### Requirement: A window holds the keyboard while it is open

A window on the platform's shared window, such as Retire or Merge Into…, SHALL keep the keyboard while it is open, SHALL close on Escape from anywhere or on a click outside it, and SHALL then give the focus back to the control that opened it. While its action is carried out it SHALL stay open, and a refusal SHALL be said in it.

#### Scenario: The keyboard stays in the window

- **WHEN** the user chooses Retire from a record's actions and presses Tab again and again
- **THEN** the focus moves between the reason and the buttons and never reaches the page behind

#### Scenario: Escape closes the window and nothing else

- **WHEN** a record is open beside its list, the user chooses Delete from its actions, and presses Escape
- **THEN** the question closes and the record is still open beside the list
- **AND** the focus is on the button of the record's actions menu

#### Scenario: Text selected out of a window does not close it

- **WHEN** the user selects text by pressing inside the window and letting go outside it
- **THEN** the window stays open

#### Scenario: A list open in the window closes first

- **WHEN** the list of people is open in Merge Into… and the user presses Escape
- **THEN** the list closes and the window stays open
- **AND** a second Escape closes the window
