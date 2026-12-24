# Agent Access

## ADDED Requirements

### Requirement: See what an app lets the user do

The agent SHALL be able to list the apps the user can use and, for each, what it lets the user do and read, with what the app says each one does and needs. An app the user cannot use SHALL be left out, so the agent never learns what it offers.

The examples use a made-up app, "Reception", where people raise requests. A request is raised, corrected and assigned only through Reception, and only one of Reception's handlers may assign one.

#### Scenario: The agent learns what Reception offers

```gherkin
Given the user can use the app "Reception"
When the agent asks what the user's apps let it do
Then "Reception" is listed with raising, correcting and assigning a request
And correcting a request says it needs the request, the new wording and the version the agent read
And removing a request is marked as destroying something
```

#### Scenario: An app the user cannot use is not listed

```gherkin
Given the user cannot use the app "Reception"
When the agent asks what the user's apps let it do
Then "Reception" is not listed
```

### Requirement: A Table names the app that changes its rows

Where an app has actions for the rows of one of its own Tables, the description of that Table SHALL name the app and say where its actions are, so an agent that starts from the Table finds them before it tries a plain change. It SHALL name only an app the user can use.

#### Scenario: A Table names the app that changes its rows

```gherkin
Given the user can use the app "Reception"
When the agent reads what the Table of Reception's requests holds
Then it is told that Reception changes them through its own actions, and where to find those
And a Table no app has actions for says nothing of the kind
```

### Requirement: Do through an app what its screen does

The agent SHALL be able to do, through an app, what the user does on the app's own screen, as the user and under the app's own rules. Where the app refuses, the agent SHALL be told why in the app's words, and nothing SHALL be changed. Each change SHALL be marked in history as made through an agent.

#### Scenario: A request is raised and its wording corrected through the app

```gherkin
Given the user can use the app "Reception"
When the agent raises the request "Printer jamed" through Reception
And the agent corrects its wording to "Printer jammed" through Reception
Then the request reads "Printer jammed"
And its history shows the user raised and corrected it, each marked as made through an agent
```

#### Scenario: A plain change is refused where the app must be used

```gherkin
Given a request "Printer jammed" the user raised in Reception
When the agent changes its wording to "Printer broken" as a plain change to the row
Then the request still reads "Printer jammed"
And the agent is told to change a request through Reception
```

#### Scenario: A handler's agent assigns a request

```gherkin
Given a request "Printer jammed" the user raised in Reception
And the user is one of Reception's handlers
When the agent assigns the request to the colleague "Priya" through Reception
Then the request is assigned to "Priya"
```

#### Scenario: The app's refusal reaches the agent

```gherkin
Given a request "Printer jammed" the user raised in Reception
And the user is not one of Reception's handlers
When the agent assigns the request to the colleague "Priya" through Reception
Then the request is assigned to no one
And the agent is told only a handler assigns a request
```

#### Scenario: A correction made on an old version is refused

```gherkin
Given a request "Printer jammed" the user raised in Reception
And a handler has corrected its wording to "Printer jammed on floor 2" since the agent read it
When the agent corrects its wording to "Printer broken" through Reception, with the version it read
Then the request still reads "Printer jammed on floor 2"
And the agent is told the request was changed since it was read
```

### Requirement: Repeating a call does not do the work twice

Each thing the agent does through an app SHALL carry a key the agent chooses. Sending the same call again with the same key SHALL give the first answer and do nothing more, so an agent that never heard the answer can safely try again.

#### Scenario: A request raised twice with one key is raised once

```gherkin
Given the user can use the app "Reception"
When the agent raises the request "Printer jammed" through Reception
And the agent sends the very same call again
Then there is one request "Printer jammed"
And both calls gave the same request
```

### Requirement: Read what an app works out

The agent SHALL be able to ask an app for what it shows the user on its own screen. The answer SHALL hold only what the user may see there.

#### Scenario: The agent reads the user's open requests

```gherkin
Given a request "Printer jammed" the user raised in Reception
And a request "Badge lost" a colleague raised, which the user may not see
When the agent asks Reception for the open requests
Then it gets "Printer jammed"
And it does not get "Badge lost"
```

### Requirement: Retire a row and bring it back

The agent SHALL be able to retire a row, giving the reason, and to bring a retired row back, where the user may. Retiring keeps the row and its history, so it is the choice that can be undone. The agent SHALL also be able to do the other things a row's page offers the user, such as submitting or renaming it.

#### Scenario: A retired customer leaves the list and comes back

```gherkin
Given the user may delete customers
When the agent retires "Coral Mart", saying "Closed down"
Then "Coral Mart" is no longer among the customers the agent finds
And its history shows the user retired it, marked as made through an agent
When the agent brings "Coral Mart" back
Then "Coral Mart" is among the customers the agent finds
```

#### Scenario: Retiring without the right is refused

```gherkin
Given the user may change customers but not delete them
When the agent retires "Coral Mart", saying "Closed down"
Then "Coral Mart" is still among the customers the agent finds
And the agent is told the user may not retire customers
```

### Requirement: See what surrounds a row

The agent SHALL be able to read, for a row the user can open, what the row's page shows beside its values: its history, its comments, who it is assigned to, its tags, its files and who it is shared with, each as far as the user may see it.

#### Scenario: The agent reads a customer's comments and who has it

```gherkin
Given a colleague has commented "Call before delivery" on "Acme Traders"
And "Acme Traders" is assigned to the user
When the agent asks what surrounds "Acme Traders"
Then it reads the comment "Call before delivery"
And it reads that "Acme Traders" is assigned to the user
```

### Requirement: Comment on, assign, tag, follow and share a row

The agent SHALL be able to comment on a row, assign it to a person, tag it, follow it and share it with a person, wherever the user could on the row's page, and under the same rules.

#### Scenario: The agent comments on a customer and assigns it

```gherkin
Given the colleague "Priya", who can read customers
When the agent comments "Called, deliver on Friday" on "Acme Traders"
And the agent assigns "Acme Traders" to "Priya"
Then the comment on "Acme Traders" is the user's
And "Acme Traders" is assigned to "Priya"
```

#### Scenario: The agent tags a customer and shares it

```gherkin
Given the colleague "Priya", who cannot read customers
When the agent tags "Acme Traders" as "priority"
And the agent shares "Acme Traders" with "Priya" to view
Then "Acme Traders" carries the tag "priority"
And "Priya" can open "Acme Traders"
And its history shows the user shared it, marked as made through an agent
```

#### Scenario: A row the user cannot open takes no comment

```gherkin
Given the user cannot read "Payroll"
When the agent comments "Check this" on a payroll row
Then the agent is refused
And the payroll row has no comment
```

### Requirement: Every way to do something is decided for agents

For everything the platform lets a person do, it SHALL be recorded either how an agent does it or why it stays with the person. Adding a new way to do something without recording that SHALL fail the platform's own checks.

#### Scenario: A new way to do something has no decision

- **WHEN** a developer adds a new way to do something and records no decision for agents
- **THEN** the platform's checks fail and name it

### Requirement: Some things stay with the person

An agent SHALL NOT be offered what would let it widen or outlast the token the user gave it, or what belongs to the user's own screen: signing in, access tokens and service accounts, acting as another person, installing or removing apps, purging rows with their history, the user's own preferences, and uploading a file.

#### Scenario: The agent cannot delete rows together with their history

- **WHEN** a System Manager's agent asks to purge a row
- **THEN** it is refused and told this is for its person to do on the screen
- **AND** the row is still there

#### Scenario: An action named inside a Table's name is refused

- **WHEN** a System Manager's agent adds a row to a Table and writes the purge action into the Table's name
- **THEN** it is refused, and no row is removed

#### Scenario: The agent has no way to make a token

- **WHEN** the agent's app lists what the agent can do
- **THEN** nothing in the list makes, renames or revokes an access token

## MODIFIED Requirements

### Requirement: The agent's app knows which actions change data

Each action SHALL tell the agent's app whether it only reads, adds, or changes or deletes what is
there, so the app can run reads freely and ask the user before a change or a deletion.

#### Scenario: Deleting is flagged for approval

```gherkin
When the agent's app lists what the agent can do
Then finding and opening rows are marked as reading only
And changing and deleting a row are marked as altering existing data
```

#### Scenario: Removing a column and importing are flagged for approval

```gherkin
When the agent's app lists what the agent can do
Then checking a file is marked as reading only
And removing a column, importing a file and undoing an import are marked as altering existing data
```

#### Scenario: Running an app's action is flagged for approval

```gherkin
When the agent's app lists what the agent can do
Then listing what an app offers, reading from an app and reading what surrounds a row are marked as reading only
And running an app's action and running a row's action are marked as altering existing data
```
