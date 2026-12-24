# app-navigation Specification

## MODIFIED Requirements

### Requirement: Every page shares one sidebar chrome

Featherbase Admin, the account pages and every app SHALL share one chrome, the sidebar, with no top bar beside it on a wide window. Its top SHALL hold the application switcher and its foot the account. Every sidebar SHALL collapse to a rail of its icons by its own control or `Ctrl+B` / `Cmd+B`, never while the user types in a field, remembered for the person across applications and devices. At phone width it SHALL be a drawer opened from a slim header holding only its menu button.

#### Scenario: The sidebar collapses the same way in every application

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user presses Ctrl+B in Tickets
Then Tickets' navigation shows only its icons
When the user opens Dash
Then Dash's navigation shows only its icons too
When the user expands the sidebar from the sidebar itself
Then Dash's navigation is shown in full
```

#### Scenario: Typing keeps the shortcut for the field

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user presses Ctrl+B while typing in Tickets' search
Then Tickets' navigation stays shown
```

#### Scenario: The account pages carry the application switcher

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user opens Sign-in methods from Dash's account menu
Then the application name shows Featherbase
And Tickets and Dash are offered beside it
```

#### Scenario: The account pages on Dash's own address

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
And Dash has an address of its own
When the user opens Sign-in methods from Dash's account menu on that address
Then the application name shows Dash
And Tickets is offered beside it
```
