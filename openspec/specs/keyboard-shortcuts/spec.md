# keyboard-shortcuts Specification

## Purpose
Featherbase teaches its keyboard shortcuts quietly. A person can see which key does what, look up every shortcut on the page, and is given a small tip when they keep doing by mouse what a key does faster. When someone who knew a key slips back to the mouse, Featherbase reminds them. Tips never block the page, back off when ignored, and can be quieted for a while but never for good. What a person has learnt goes with them to any device.

## Requirements

### Requirement: Shortcuts are visible where they work

A control that has a keyboard shortcut SHALL name its key when the user rests the pointer on it, and the user SHALL be able to open a list of the shortcuts on the page they are on. While that list is open, every control on screen that has a shortcut SHALL show its key next to it.

#### Scenario: Looking up the page's shortcuts

```gherkin
Given the user is on an Admin page with the sidebar
When the user opens the list of keyboard shortcuts
Then the list includes collapsing the sidebar with its key
And the sidebar's control shows that key next to it
```

### Requirement: A quiet tip teaches a shortcut

After the user has done something three times in a row with the mouse that has a shortcut they have never used, Featherbase SHALL show one small tip naming the key. A tip SHALL never block the page, and each tip the user ignores SHALL double the number of mouse uses before the next one.

#### Scenario: Collapsing the sidebar by mouse three times

```gherkin
Given the user has never collapsed the sidebar with its key
When the user collapses or expands the sidebar with the mouse three times in a row
Then a tip names the key for collapsing the sidebar
```

### Requirement: Featherbase reminds a user who forgets

Featherbase SHALL keep noticing how the user does each thing. If a user who has used a shortcut goes back to the mouse for it three times in a row, at least a day after they last used the key, Featherbase SHALL show a reminder that says so, and the list of shortcuts SHALL show that shortcut as slipping.

#### Scenario: Going back to the mouse a day later

```gherkin
Given the user collapsed the sidebar with its key two days ago
When the user collapses or expands the sidebar with the mouse three times in a row
Then a reminder says they have used the mouse three times since they last used the key
And the list of shortcuts shows collapsing the sidebar as slipping
```

### Requirement: Tips can be quieted for a while, never for good

The user SHALL be able to quiet tips: for a week the first time, a month the second, then three months each time after. Tips SHALL come back on their own when the time is up, and the user can bring them back sooner.

#### Scenario: Quieting tips twice

```gherkin
Given the user quieted tips once before
When the user quiets tips from a tip on 17-Nov-2026
Then no tip appears until 17-Dec-2026
```

### Requirement: What a user has learnt follows them

What the user has learnt SHALL be kept with their account, so it is the same on any device they sign in from.

#### Scenario: Signing in on another computer

```gherkin
Given the user collapsed the sidebar with its key on one computer
When the user signs in on another computer and opens the list of keyboard shortcuts
Then collapsing the sidebar shows as in use
```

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
- **THEN** the keys, and what they do, stand near the button that raises it, over nothing

Proved in a real browser by the tour `apps/web/tours/errands.tour.ts`: only there is anything laid out.
