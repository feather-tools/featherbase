# Tickets workspace

## REMOVED Requirements

### Requirement: Connection status stays out of the way

**Reason**: The line said on every visit that connections most sites never use were not set up. The settings page says it, where it can be changed.
**Migration**: None. Someone who may change the settings opens them from the page's "…" menu.

## ADDED Requirements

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

## MODIFIED Requirements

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
