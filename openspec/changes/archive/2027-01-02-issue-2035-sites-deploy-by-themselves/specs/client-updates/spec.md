## MODIFIED Requirements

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

## ADDED Requirements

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
