## MODIFIED Requirements

### Requirement: Change applications from the shared navigation

The user SHALL change between accessible applications and Featherbase through the existing application-name dropdown in every application, Tickets and Dash among them, without a separate administration control or duplicate platform link. Unavailable applications and destinations the user cannot access SHALL NOT be offered. Signing in SHALL still take Dash's reader to Dash.

#### Scenario: Featherbase is a destination alongside the applications

```gherkin
Given the user can open Featherbase, Tickets and Dash
When the user chooses Featherbase from Tickets' application name
Then Featherbase opens
And no separate administration control is offered on Tickets
```

#### Scenario: A reader sees only accessible destinations

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user opens the application choices in Dash
Then Dash, Featherbase and Tickets are offered
```

#### Scenario: Someone with no grant of their own is offered only Tickets

```gherkin
Given the user holds no grant of their own
When the user opens the application choices in Tickets
Then only Tickets is offered
```

#### Scenario: Dash's reader lands in Dash

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user signs in
Then Dash opens
And Featherbase lists only the tables their roles reach
```

### Requirement: Applications share app-focused navigation

Every application SHALL use one app-focused sidebar with Featherbase's shared navigation presentation rather than competing platform menus, and keep its own navigation there. Tickets SHALL retain its ticket views; Dash SHALL retain its store selection alongside the application choice and its report destination in the shared navigation.

#### Scenario: Tickets keeps its ticket views

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
And the user has raised a ticket titled Count the blue shirts
When the user opens My Requests through the shared navigation
Then the ticket Count the blue shirts is shown
And the shared navigation identifies My Requests as current
```

#### Scenario: Dash keeps the selected store

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
And the user has selected Lakeside in Dash
When the user opens the report through the shared navigation
Then Lakeside remains selected
And Dash shows the report state for Lakeside
```

### Requirement: Every page shares one sidebar chrome

Featherbase Admin, the account pages and every app SHALL share one chrome, the sidebar, with no top bar beside it on a wide window. Its top SHALL hold the application switcher and its foot the account. Every sidebar SHALL collapse to a rail of its icons by its own control or `Ctrl+B` / `Cmd+B`, never while the user types in a field, remembered per person in that browser across applications. At phone width it SHALL be a drawer opened from a slim header holding only its menu button.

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
