# client-updates Specification

## Purpose
Keep a client's site on a current Featherbase version without anyone having to remember it, and ask its owner only when an update can't be taken back.

## Requirements

### Requirement: A newer version is tried without touching the site

The system SHALL bring a client's apps to the newest published Featherbase version apart from the live site, and run every app's tests on it. When there is nothing newer, nobody SHALL be told anything.

#### Scenario: A newer version is found

```gherkin
Given Acme's site runs a version from last week
And two newer versions exist, of which only the older one is published yet
When the update runs
Then Acme's apps are prepared for the published one
And Acme's site is unchanged
```

#### Scenario: Nothing is newer

```gherkin
Given Acme's site runs the newest published version
When the update runs
Then nobody is told anything
```

### Requirement: An update that can be undone may go live by itself

When every test passes and everything the update changes in the database can be undone, the update SHALL go live by itself if the site's owner chose that. Otherwise it SHALL wait for the owner. Once somebody has gone back from an update, none SHALL go live by itself until the owner says yes to one. If the site does not take an update that went live by itself, the owner SHALL be told.

#### Scenario: A safe update goes live

```gherkin
Given Acme's owner chose that safe updates go live by themselves
And the update adds a column, which can be undone
When its tests pass
Then the update goes live
And the owner is not asked anything
```

#### Scenario: The owner chose to be asked every time

```gherkin
Given Acme's owner chose that every update waits
And the update changes nothing in the database
When its tests pass
Then the update waits for the owner
```

#### Scenario: The owner went back

```gherkin
Given a safe update of Acme's went live by itself
And Acme's owner went back to the version before
When the update runs again
Then the update waits for the owner
```

#### Scenario: The site does not take the update

```gherkin
Given a safe update of Acme's went live by itself
When Acme's site fails to start on it
Then the owner is told that the site still runs the version before
```

### Requirement: An update that can't be undone waits for the owner

An update that changes the database in a way that can't be undone, or that doesn't say, SHALL always wait. The owner SHALL be told in plain words what can't be undone and what is new, and SHALL be able to say yes from that message.

#### Scenario: Private notes become readable by everyone

```gherkin
Given Acme's owner chose that safe updates go live by themselves
And the update makes every private note readable by all, which can't be undone
When its tests pass
Then the update waits for the owner
And the message says that private notes become readable, for good
```

#### Scenario: A database change that doesn't say

```gherkin
Given the update has a database change that says nothing about undoing it
When its tests pass
Then the update waits, and the message counts that change as one that can't be undone
```

### Requirement: An update that fails its tests is never offered

When a test fails, the owner SHALL be told what failed, and SHALL NOT be offered the update.

#### Scenario: An app's tests fail

```gherkin
Given Acme's Projects app fails its tests on the newer version
When the update runs
Then the owner is told that Projects failed
And there is nothing to say yes to
```

### Requirement: One message at a time

The owner SHALL have at most one open message about updates. Each run SHALL bring it up to date, and close it once nothing waits.

#### Scenario: The next night brings more changes

```gherkin
Given an update has waited for Acme's owner since yesterday
When a newer version is tried tonight
Then the same message now speaks of the newer version
```

#### Scenario: A failing update is fixed

```gherkin
Given the owner was told yesterday that the update failed its tests
When tonight's newer version passes them and waits
Then yesterday's message is closed, and one that can be said yes to is open
```

#### Scenario: Somebody worked on the waiting update

```gherkin
Given a person added their own work to the waiting update
When the update runs again
Then their work is still there
```

### Requirement: A database change says whether it can be undone

Each new database change SHALL say, in words the owner can read, what it changes and whether it can be undone. "Can be undone" means that the version before still works afterwards and nothing is lost. One that doesn't say, or that removes something and claims it can be undone, SHALL be refused before it is part of Featherbase.

#### Scenario: A change that says nothing

```gherkin
Given a new database change that does not say whether it can be undone
When it is checked
Then it is refused, and the refusal shows what to write
```

#### Scenario: A change that removes a column and claims it can be undone

```gherkin
Given a new database change that removes a column and says it can be undone
When it is checked
Then it is refused
```
