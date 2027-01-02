# Client Updates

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

A site's owner SHALL choose which updates wait for them: every one, only one that can't be undone, or none. When every test passes and the owner's choice lets the update go, it SHALL go live by itself. Otherwise it SHALL wait for the owner. Once somebody has gone back from an update, none SHALL go live by itself until the owner says yes to one. If the site does not take an update that went live by itself, the owner SHALL be told.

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

#### Scenario: A site only for testing takes everything

```gherkin
Given Acme's owner chose that no update waits
And the update makes every private note readable by all, which can't be undone
When its tests pass
Then the update goes live
And the owner is not asked anything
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

An update that changes the database in a way that can't be undone, or that doesn't say, SHALL wait, unless the owner chose that no update waits. The owner SHALL be told in plain words what can't be undone and what is new, and SHALL be able to say yes from that message.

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

### Requirement: A change to the apps goes out once, on the newest version that passes

Where a client's host deploys a branch of its own, only the job SHALL move that branch, and forward only. A change merged into the client's apps SHALL go out once: together with a newer version that passes its tests and may go by itself, and otherwise on the version the site has. A run that finds another change merged meanwhile SHALL send nothing.

#### Scenario: Only the apps changed

```gherkin
Given Acme's host deploys a branch that only the job moves
And Acme's site runs the newest published version
When a change to Acme's apps is merged
Then the change is sent to the host
And nobody is told anything
```

#### Scenario: The apps and Featherbase both changed

```gherkin
Given Acme's host deploys a branch that only the job moves
And a newer version is published, which can be undone
When a change to Acme's apps is merged
Then the change and the newer version are sent to the host together
```

#### Scenario: The newer version fails the apps' tests

```gherkin
Given Acme's host deploys a branch that only the job moves
And Acme's Projects app fails its tests on the newer version
When a change to Acme's apps is merged
Then the change is sent to the host on the version the site has
And the owner is told that Projects failed
```

#### Scenario: The newer version waits for the owner

```gherkin
Given Acme's host deploys a branch that only the job moves
And the update makes every private note readable by all, which can't be undone
When a change to Acme's apps is merged
Then the change is sent to the host on the version the site has
And the update waits for the owner
```

#### Scenario: Another change is merged while the first is tested

```gherkin
Given Acme's host deploys a branch that only the job moves
And a newer version is published, which can be undone
When a second change is merged while the first is tested
Then the run of the first sends nothing to the host
And the run of the second sends both changes and the newer version
```

#### Scenario: The deploy branch holds something main does not

```gherkin
Given Acme's host deploys a branch that only the job moves
And somebody put a commit there that is not on Acme's main
When a change to Acme's apps is merged
Then nothing is sent to the host, and the run says why
```

### Requirement: The owner is told when the site does not take what was sent

After anything is sent to a client's host, the system SHALL wait for the host's word. When the host says it failed, or says nothing, the owner SHALL be told that the site still runs what it ran before. That message SHALL close by itself once the site takes a later one, and SHALL leave an update that waits for the owner as it is.

#### Scenario: The site does not take an app change

```gherkin
Given Acme's host deploys a branch that only the job moves
And an update waits for Acme's owner
When a change to Acme's apps is sent to the host and the site fails to start on it
Then the owner is told that the site still runs what it ran before
And the update still waits for the owner
```

#### Scenario: The site takes the next one

```gherkin
Given the owner was told that Acme's site did not take a change
When the next change is sent to the host and the site starts on it
Then that message is closed
```
