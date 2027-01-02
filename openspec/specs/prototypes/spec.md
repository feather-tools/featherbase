# Prototypes

## Purpose
Let a screen be tried out and agreed as the screen that will be built: a page in a real local Featherbase, made of the UI kit's own parts, on made-up data.

## Requirements

### Requirement: A prototype is a page in the real site

A prototype of a platform screen SHALL be shown inside the Admin of a running local Featherbase, in the Admin's own frame, and SHALL say on the page that it is a prototype on made-up data. A site that is not run for development SHALL have no prototype.

#### Scenario: Open a prototype inside the Admin

```gherkin
Given a System Manager works in a local Featherbase
When they open the prototype "starter"
Then the prototype's screen is shown inside the Admin, beside its sidebar
And the page says it is a prototype on made-up data
```

#### Scenario: A prototype nobody wrote

```gherkin
Given a System Manager works in a local Featherbase
When they open the prototype "no-such-prototype"
Then the page says there is no prototype of that name
And it names the prototypes there are
```

### Requirement: A prototype shows every state a screen is agreed in

A prototype SHALL let the person looking at it switch between the populated, empty, loading, failed and no-access states of its screen, and SHALL keep the chosen state in the address.

#### Scenario: Switch the state shown

```gherkin
Given a System Manager has the prototype "starter" open with its made-up rows
When they choose the state "Empty"
Then the screen shows its empty state instead of the rows
When they choose the state "No Access"
Then the screen says they can't open it
```

### Requirement: A prototype is made of the kit's parts

A prototype SHALL take every control, colour and style from the UI kit. A prototype that draws a control of its own, writes out a colour, styles an element by hand or imports anything but the kit SHALL fail the check. A part the kit does not have SHALL be put in a box marked as not in the kit, and a built screen SHALL NOT use that box or the prototype's strip.

#### Scenario: A control drawn by hand is refused

```gherkin
Given a prototype that draws a button of its own
When the prototype is checked
Then the check names the button and the kit's part to use in its place
```

#### Scenario: A part the kit lacks is listed

```gherkin
Given a prototype with a part marked as not in the kit, "Route for the day"
When the prototype is checked
Then the check passes
And "Route for the day" is listed as not in the kit yet
```

### Requirement: One command starts the prototype's site

`pnpm prototype` SHALL start a Featherbase for the checkout with its own database and its own ports, fill it with the site's made-up data, and print the address of the prototype. Run again while that site is up, it SHALL print the address and start nothing. With `--check` it SHALL open the prototype in each state in a headless browser, save a picture of each, and fail when the page logs an error. With `--file` it SHALL write the prototype as one HTML file that opens without a server.

#### Scenario: Two checkouts prototype side by side

- **GIVEN** two checkouts of the repository
- **WHEN** `pnpm prototype` is run in each
- **THEN** each gets a site with a database and ports of its own, derived from the checkout's folder
- **AND** neither touches the other's data or `pnpm dev`'s
