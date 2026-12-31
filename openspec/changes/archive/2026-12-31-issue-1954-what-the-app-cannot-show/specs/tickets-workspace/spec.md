## ADDED Requirements

### Requirement: A link opens the ticket it names, or says it isn't here

An address that names a ticket SHALL open that ticket and never another in its place, also while it is being read. A ticket that doesn't exist, is retired, or that the person may not read SHALL be said not to be here, in the same words, with a way back to the list. The address SHALL stay as it was.

#### Scenario Outline: A ticket that isn't here

```gherkin
Given a ticket in the queue, and a link to <another>
When the user opens the link
Then Tickets says that ticket isn't here, and shows no other
And the address still names it
When the user goes back to the list
Then the queue's first ticket is open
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
