# Tickets workspace

## Purpose
How Tickets sits inside Featherbase. A person moves around Tickets the way they move around every other app, and the top of the page goes to the work: the queue and the ticket being handled.

## Requirements

### Requirement: Tickets uses Featherbase's shared navigation

Tickets SHALL show its views and ticket types in Featherbase's shared app navigation, under the shared top bar, and SHALL draw no navigation, sign-in or account controls of its own.

#### Scenario: Moving between views in the shared navigation

```gherkin
Given the user is support staff with tickets assigned to them
When the user opens Tickets
Then Tickets' views are listed in the shared app navigation
And Tickets shows no navigation or account controls of its own
When the user chooses the view of tickets assigned to them
Then the queue shows only the tickets assigned to the user
```

#### Scenario: Narrowing the queue to one ticket type

```gherkin
Given the queue holds an access request and a data quality issue
When the user chooses the access request type in the shared app navigation
Then the queue shows the access request and not the data quality issue
```

### Requirement: The work comes first

When Tickets opens, the queue and the selected ticket SHALL be the first things on the page, with the ticket's state, the person it is assigned to and the actions the user can take now. No introductory text SHALL sit above them.

#### Scenario: The ticket and its actions are at the top

```gherkin
Given the user is support staff and a new access ticket waits in the queue
When the user opens Tickets and selects that ticket
Then the ticket's title, state and assignee are shown at the top of the page
And the actions the user can take on it now are offered beside them
```

### Requirement: Feedback on a report
Tickets SHALL keep "Feedback on a report", raised from a report by the person themselves. Its details SHALL be only its known fields, its quick pick one of the five a report offers, and its link back to the view a path on this instance. They SHALL be private to the raiser and support, and the ticket SHALL start New with nobody assigned.

#### Scenario: A link that leaves the instance is refused

- **WHEN** a report raises feedback whose link back is "https://elsewhere.example"
- **THEN** Tickets refuses it and no ticket is created

### Requirement: Feedback on a report shows where it came from
The ticket page SHALL show feedback on a report under "From the report", the report a link back to the view. A person SHALL be able to read their own open feedback on one report.

#### Scenario: The raiser reads their open feedback on a report

- **GIVEN** a reader raised two pieces of feedback on Sales versus target and one on Stock on hand
- **WHEN** they ask for their open feedback on Sales versus target
- **THEN** they get the two, newest first, and nobody else's

### Requirement: A ticket's history leads to the people in it

Each person a ticket's history names SHALL lead to their record for a user who may open it. For anyone else the name SHALL be plain text.

#### Scenario: Open whoever wrote a note

```gherkin
Given Support assigned Anjali's ticket to Bala and wrote a note on it
And the user is support staff who may read people
When the user looks at the ticket's history
Then Support's name leads to their record, on the note and on the assignment
And Bala's name leads to his record
```

#### Scenario: The names are plain text for someone who may not read people

```gherkin
Given Support assigned Anjali's ticket to Bala and wrote a note on it
And the user is support staff who may not read people
When the user looks at the ticket's history
Then Support's and Bala's names are plain text
```

### Requirement: A link opens the ticket it names, or says it isn't here

An address that names a ticket SHALL open that ticket and never another in its place, also while it is being read. A ticket that doesn't exist, is retired, or that the person may not read SHALL be said not to be here, in the same words, with a way back to the list. The address SHALL stay as it was.

#### Scenario Outline: A ticket that isn't here

```gherkin
Given a ticket in the queue, and a link to <another>
When the user opens the link
Then Tickets says that ticket isn't here, and shows no other
And the address still names it
When the user goes back to the list
Then the other tickets are listed
Examples:
  | another                        |
  | a ticket that does not exist   |
  | a ticket that is retired       |
  | a ticket they may not read     |
```

#### Scenario: A ticket that is slow to come

```gherkin
Given a ticket in the queue, and a link to an older one
When the user opens the link and the older ticket is slow to be read
Then Tickets says it is loading, and shows no other ticket
And the older ticket opens once it is read
```

### Requirement: Those who set up Tickets learn that nobody handles them

While nobody is named to handle tickets, Tickets SHALL say so above its list to someone who may change its settings, and lead them there. It SHALL never lead anyone else to a page they can't open.

#### Scenario: The people who set up Tickets are told that nobody handles them

```gherkin
Given nobody is named in the settings to handle tickets
When a System Manager opens Tickets
Then they are told that no ticket can be assigned yet, and led to the settings
```

#### Scenario: Someone who cannot change the settings is not led to them

```gherkin
Given nobody is named in the settings to handle tickets
When Anjali opens Tickets
Then nothing leads her to the settings
```

### Requirement: What is half written on a ticket is kept

A comment, a change to the request or the reason for a step that is not sent yet SHALL be there when the person comes back to the ticket, however they left it, until they send it or cancel it. It SHALL never be shown on, or done to, another ticket.

#### Scenario: A change to the request is half written

```gherkin
Given Support has begun to change the scope of an access request to "Gold and silver sales"
When Support opens another ticket, and then comes back
Then the change is still being written, and its scope reads "Gold and silver sales"
```

#### Scenario: A reason half written never cancels another ticket

```gherkin
Given Support is about to cancel the ticket "New access", with the reason "Raised twice" half written
When Support opens the ticket "Another access"
Then nothing is about to be cancelled there
And the reason is back when Support is about to cancel "New access" again
```
