# Agent Access

## ADDED Requirements

### Requirement: A comment written through an agent says so

A comment, question, note, decision or reply an agent writes SHALL say so after its writer's name, as "via <token label>", with the label the access token had at that moment, wherever comments are read, by people and by other agents. One the user writes themselves SHALL carry no such mark. The mark comes from Featherbase's own record, so nobody SHALL be able to set it or take it away.

#### Scenario: A comment through an agent is marked

```gherkin
Given the user has connected an agent with their access token labelled "Claude on my laptop"
When the agent comments "Called, deliver on Friday" on "Acme Traders"
And the user comments "Friday is fine" themselves
Then "Called, deliver on Friday" reads "via Claude on my laptop" after the user's name
And "Friday is fine" carries no mark
```

#### Scenario: Another agent reads who wrote what

```gherkin
Given an agent has asked, noted, decided and replied on "Acme Traders"
And the user has commented "Friday is fine" themselves
When another agent asks what surrounds "Acme Traders"
Then everything the first agent wrote is marked with its label
And "Friday is fine" is not marked
```

#### Scenario: The mark cannot be forged

```gherkin
Given a comment the user wrote and a comment their agent wrote
When the user saves the first saying an agent wrote it, and the second saying none did
And their agent tries the same
Then the first is still not marked as written through an agent
And the second still is
```

### Requirement: Words changed by the other hand say that too

The mark says who wrote the comment, whatever happens to it later. When an agent changes the words of a comment the user wrote, or the user changes the words of one an agent wrote, the comment SHALL say that it was edited, and by which of the two. Only its words count: making it a note, answering it or closing it is no edit, nor are words put back as their writer left them. An agent that signs in again is the same agent.

#### Scenario: The agent rewords the user's comment

```gherkin
Given the user has commented "Friday is fine" themselves
When their agent changes it to "Friday before noon is fine"
Then the comment reads "edited via Claude on my laptop" after the user's name
```

#### Scenario: The user rewords the agent's comment

```gherkin
Given their agent has commented "Called, deliver on Friday"
When the user changes it to "Called, deliver on Saturday"
Then the comment reads "via Claude on my laptop, edited by hand" after the user's name
```
