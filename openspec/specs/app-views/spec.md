# app-views Specification

## Purpose

What is kept about each time a person opens a view in an app, so that a long read, a glance, a stall and giving up can be told apart.

## Requirements

### Requirement: Each opening of a view leaves one record
When a page of an app says a person opened a view, the platform SHALL keep one record of that opening: the person, the app, the view, when it was opened, when it became ready, when it was last hidden and returned to, when it ended, and how long it was on screen. What was not heard SHALL stay blank and never be guessed.

#### Scenario: A view read and closed

```gherkin
Given an app running on this site
When a person opens the view "daily-sales", it is ready after 2 seconds, and they close it after 60
Then there is one record naming the person, the app and "daily-sales"
And it says ready 2 seconds after opening, ended 60 seconds after opening, and 60 seconds on screen
```

#### Scenario: Closed before it was ready

```gherkin
Given an app running on this site
When a person opens the view "daily-sales" and closes it after 3 seconds, before it is ready
Then the record has an end and no ready time
```

#### Scenario: Hidden and never returned to

```gherkin
Given an app running on this site
When a person opens the view "daily-sales" and hides its tab after 10 seconds, and nothing more is heard
Then the record has the time it was hidden, 10 seconds on screen, and no end
```

#### Scenario: A late report changes nothing

```gherkin
Given an app running on this site
And a person's opening of "daily-sales" that has already ended
When an earlier report of that opening arrives late
Then the record still has its end
```

### Requirement: A record is always the signed-in person's own
The person on a record SHALL be the one signed in, whatever the page says. Nobody SHALL be able to change another person's record. An opening made while viewing as someone SHALL leave no record.

#### Scenario: Another person's opening cannot be changed

```gherkin
Given an app running on this site
And one person's opening of "daily-sales"
When another person sends a report with that opening's id
Then the record still names the first person and is unchanged
```

#### Scenario: Viewing as someone

```gherkin
Given an app running on this site
And a tester viewing as another person
When the tester opens the view "daily-sales"
Then there is no record of it for either of them
```

### Requirement: Recording never gets in the way
A page SHALL neither wait for a report of an opening nor fail because one was refused, lost or blocked.

#### Scenario: Reports are blocked

- **WHEN** every report of an opening is blocked on its way
- **THEN** the page works as it would without them
