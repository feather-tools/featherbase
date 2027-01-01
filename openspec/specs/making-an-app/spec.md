# making-an-app Specification

## Purpose
How a developer, or an agent working for one, makes an app for Featherbase: starting it, adding to it, and knowing it is
ready. An app says what it holds in one file, its declaration. The commands here write that file and the code beside it, so
that what they make can be installed as it is and then changed by hand.

## Requirements

### Requirement: Start an app with one command

A developer SHALL be able to make a new app with one command. It SHALL pass every check and SHALL install as it is.

#### Scenario: A workshop app

```gherkin
Given a folder for a client's apps
When the developer makes an app called "workshop"
Then the app passes the check of apps and sites
And once it is built and installed on a site, a person can add a row to its first Table
```

### Requirement: Add a part with everything it needs

A developer SHALL be able to add a Table, a column, a page, an action or a read to an app with one command each. An action is
what a person does through the app; a read is a question it answers. Each command SHALL write the app's declaration
and the code together, and an action or a read SHALL come with a test.

#### Scenario: An action on a repair

```gherkin
Given the app "workshop"
When the developer adds a Table of repairs, an action that finishes a repair and a page that lists them
Then the app passes the check of apps and sites
And once it is built and installed on a site, a person can run the action on a repair
And the app's page opens
```

### Requirement: A change to an app in use brings its upgrade step

Where an app may already be installed somewhere, a change to its Tables SHALL come with the step that upgrades those sites, and
the app's next version. An app nobody can have yet SHALL take the change as it is.

#### Scenario: A column added to an app in use

```gherkin
Given the app "workshop" at version 0.1.0 on the main branch
When the developer adds a column "priority" to repairs, and then a column "due"
Then the app is at version 0.1.1, with one upgrade step that adds both
And a site that holds version 0.1.0 upgrades to it and keeps its repairs
```

#### Scenario: A column added to an app that is new

```gherkin
Given the app "workshop", not yet on the main branch
When the developer adds a column "priority" to repairs
Then the app is still at version 0.1.0, with no upgrade step
```

### Requirement: What a developer wrote stays as written

A command that adds a part SHALL leave the rest of the app as the developer wrote it. When it cannot finish, it SHALL change nothing
and say why.

#### Scenario: A name already taken

```gherkin
Given the app "workshop" with a Table of repairs
When the developer adds a Table of repairs again
Then the command fails and says the Table is already there
And no file of the app has changed
```

### Requirement: One command says whether an app is ready

A developer SHALL be able to run everything an app should pass before its work is done with one command: the check of apps and
sites, its versions and upgrade steps against the main branch, its types and its tests. Each finding SHALL say what to do
next. A program SHALL be able to read the answer.

#### Scenario: A change without its version

```gherkin
Given the app "workshop" at version 0.1.0 on the main branch
When the developer changes the title in its declaration by hand and asks whether the app is ready
Then the command fails and says the app needs a higher version, and how to give it one
And the same answer, asked for by a program, names the check, the app and what to do next
```

#### Scenario: Nothing left to do

```gherkin
Given the app "workshop" at version 0.1.0 on the main branch
When the developer asks whether the unchanged app is ready
Then every check passes and the command succeeds
```

### Requirement: The platform tells an agent how to make an app

What an app is built against SHALL carry a guide for agents, of that same version: what the platform gives an app, the rules an app
keeps, and these commands. A new repository of apps SHALL point its agent to it.

#### Scenario: An agent opens a new repository

```gherkin
Given a folder for a client's apps
When the developer makes an app called "workshop"
Then the repository tells an agent where the guide is
And every command the guide names exists
```
