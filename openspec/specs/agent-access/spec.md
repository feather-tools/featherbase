# Agent Access

## Purpose

An agent is an AI assistant the user runs in an app of their own, such as Claude Code or Codex.
The user connects it to Featherbase with one of their access tokens, or by signing in (Agent
Sign-In), and from then on the agent
works with Tables the way the user could: it finds and reads the rows the user can see, and adds,
changes and deletes rows the user may change, under the same rules and in the user's name. Where
the user may, it also shapes a Table and imports a file of rows into it, and can undo that import.
Every change it makes is marked in history as made through an agent, so a reader can tell it from
the user's own work.

The examples follow one user, who can read and change the "Customer" Table, which holds "Acme
Traders" and "Bala Stores" in Chennai and "Coral Mart" in Madurai.

## Requirements

### Requirement: Connect an agent with an access token

The user SHALL be able to connect an agent to Featherbase at the instance's own address with one
of their access tokens, or by signing in (Agent Sign-In). The agent SHALL then act as the token's
owner, with exactly the owner's access. A signed-in browser alone SHALL not open this connection.

#### Scenario: The agent works as the user

```gherkin
Given the user has connected an agent with their access token
When the agent adds a customer "Dhan Agencies"
Then the customer's history shows the user added it
```

#### Scenario: Without a token the agent is turned away

```gherkin
Given the user is signed in to Featherbase in their browser
When an agent connects without an access token
Then the connection is refused and no Table is reachable
```

### Requirement: History marks a change made through an agent

A change an agent makes SHALL appear in the row's history under the token's owner, as any of the
owner's changes does, and SHALL also be marked as made through an agent, with the label the
access token had at that moment. A person reading the history SHALL read the mark after the
owner's name, as "<owner> edited via <token label>". A change the owner makes in Featherbase
themselves SHALL carry no such mark.

#### Scenario: A change through an agent is marked

```gherkin
Given the user has connected an agent with their access token labelled "Claude on my laptop"
When the agent changes the city of "Acme Traders" to "Madurai"
Then the change in its history is by the user
And the history reads "edited via Claude on my laptop" after the user's name
```

#### Scenario: A change by hand is not marked

```gherkin
When the user changes the city of "Acme Traders" to "Madurai" themselves
Then the change in its history is by the user
And it is not marked as made through an agent
```

### Requirement: A service account's agent acts as that account

An access token of a service account SHALL connect an agent too. The agent SHALL then act as the
service account, with only the account's own roles, and its changes SHALL be marked in history as
any agent's are.

#### Scenario: A service account's agent sees only what the account may read

```gherkin
Given a service account "nightly-sync" that can read "Customer" but not "Payroll"
When an agent connected with the account's access token asks which Tables it can work with
Then "Customer" is listed
And "Payroll" is not
```

#### Scenario: A service account's change is marked

```gherkin
Given an agent connected with the access token "Sync agent" of the service account "nightly-sync"
When the agent adds a customer "Dhan Agencies"
Then the customer's history shows "Automation (nightly sync)" added it
And it is marked as made through an agent with the token "Sync agent"
```

### Requirement: See the Tables the user can read

The agent SHALL be able to list the Tables the user can read, and only those. The Tables of an app
that is switched off, or that can't run on this server, SHALL be left out, and every other Table
SHALL still be listed.

#### Scenario: A Table the user cannot read is not listed

```gherkin
Given the user can read "Customer" but not "Payroll"
When the agent asks which Tables it can work with
Then "Customer" is listed
And "Payroll" is not
```

#### Scenario: An app that is switched off leaves the other Tables listed

```gherkin
Given the user can read "Order" of the app "Shop" and "Place" of the app "Depot"
And the app "Depot" is switched off
When the agent asks which Tables it can work with
Then "Order" is listed
And "Place" is not
```

#### Scenario: An app that can't run leaves the other Tables listed

```gherkin
Given the user can read "Order" of the app "Shop" and "Place" of the app "Depot"
And the app "Depot" is on, but this server does not have its code
When the agent asks which Tables it can work with
Then "Order" is listed
And "Place" is not
```

### Requirement: Learn what a Table holds

The agent SHALL be able to ask what a Table holds: each column it may read, what kind of value it
takes, whether it is required, the choices it allows and the Table a link points to. Columns the
user may not see SHALL be left out, so the agent never learns they exist. A column that holds a
credential, such as a password hash, SHALL be left out for everyone, an administrator included.

#### Scenario: The agent learns how to fill a Table

```gherkin
Given "Customer" requires a name and offers the choices "Retail" and "Wholesale" for its type
When the agent asks what "Customer" holds
Then it learns that a name is required and that the type is "Retail" or "Wholesale"
```

#### Scenario: A sensitive column stays unknown

```gherkin
Given "Customer" has a sensitive credit limit the user may not see
When the agent asks what "Customer" holds
Then the credit limit is not mentioned
```

#### Scenario: An administrator's agent never hears of a password hash

```gherkin
Given the user is an administrator
When the agent asks what "Person" holds
Then it learns of the full name and the email
And no password hash is mentioned
```

### Requirement: Find rows with conditions

The agent SHALL be able to find rows of a Table by conditions on their columns, in an order it
chooses, a page at a time, and be told how many rows match in all. A page SHALL hold at most 100
rows, so a large Table never floods the agent. An agent that names no columns SHALL get every
column it may read except its nested rows.

#### Scenario: Customers in one city

```gherkin
When the agent asks for customers in Chennai
Then it gets "Acme Traders" and "Bala Stores"
And it is told 2 customers match
```

#### Scenario: A page is capped

```gherkin
Given "Customer" holds 250 customers
When the agent asks for 500 customers at once
Then it gets 100 of them
And it is told 250 match, so it can ask for the next page
```

#### Scenario: People without naming columns

```gherkin
Given a person "Asha Rao" who has a password
When an administrator's agent asks for the people named "Asha Rao" and names no columns
Then it gets "Asha Rao" with her email
And no password hash comes with her
```

### Requirement: Open one row

The agent SHALL be able to open one row by its id and get every value in it the user may see,
including its nested rows.

#### Scenario: Opening a customer

```gherkin
When the agent opens "Acme Traders"
Then it gets its city "Chennai" and its contacts
```

### Requirement: Add a row

The agent SHALL be able to add a row to a Table the user may add to. The same checks and
automations run as when the user saves the row themselves.

#### Scenario: A check refuses a bad row

```gherkin
Given "Customer" requires a name
When the agent adds a customer with no name
Then nothing is added
And the agent is told the name is required
```

### Requirement: Change a row

The agent SHALL be able to change a row the user may change. Only the values it names SHALL change;
every other value stays as it was.

#### Scenario: Moving a customer

```gherkin
When the agent changes the city of "Acme Traders" to "Madurai"
Then "Acme Traders" is in Madurai
And its other values are unchanged
And its history shows the user made the change
```

### Requirement: Delete a row

The agent SHALL be able to delete a row only where the user may delete it, under the same rules as
deleting it by hand.

#### Scenario: Deleting without the right is refused

```gherkin
Given the user may change customers but not delete them
When the agent deletes "Coral Mart"
Then "Coral Mart" is still there
And the agent is told the user may not delete customers
```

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

### Requirement: A refusal tells the agent what to fix

When an action is refused or fails, the agent SHALL be told why in plain words, naming the column
at fault where there is one, and nothing SHALL be changed.

#### Scenario: An unknown column is named

```gherkin
When the agent changes the "region" of "Acme Traders" and "Customer" has no such column
Then "Acme Traders" is unchanged
And the agent is told "Customer" has no column "region"
```

### Requirement: A change never overwrites one the agent has not seen

When the agent changes a row, it SHALL say which version of the row it read. If someone changed the
row after that, or the agent says no version, nothing SHALL change and the agent SHALL be told to
read the row again.

#### Scenario: An agent's update of a row changed since it read it is refused

```gherkin
Given the agent has read "Acme Traders"
And the user has since changed its city to "Salem" themselves
When the agent changes the city of "Acme Traders" to "Madurai"
Then "Acme Traders" is still in Salem
And the agent is told it was changed after it read it
```

#### Scenario: An agent's update without the version it read is refused

```gherkin
When the agent changes the city of "Acme Traders" to "Madurai" without saying which version it read
Then "Acme Traders" is still in Chennai
And the agent is told to read the row first
```

### Requirement: Shape a Table through an agent

Where the user may build Tables, the agent SHALL be able to add, rename, change and remove a
Table's columns under the same rules as the user building it in Featherbase. Where the user may
not, nothing SHALL change and the agent SHALL be told why.

#### Scenario: A region for every customer

```gherkin
Given the user may build Tables
When the agent adds a "region" column to "Customer"
Then every customer has a region, empty for now
```

#### Scenario: A city cannot become a number

```gherkin
Given the user may build Tables
When the agent changes the city column of "Customer" to hold numbers
Then the city column still holds text, with every customer's city
And the agent is told the city's type cannot change
```

#### Scenario: Shaping a Table needs the right to build Tables

```gherkin
Given the user may change customers but may not build Tables
When the agent adds a "region" column to "Customer"
Then "Customer" has no region column
And the agent is told building Tables needs the System Manager role
```

### Requirement: Make a Table for a file

The agent SHALL be able to ask which Table would hold a file: a column for each heading, with the
kind of value its cells hold. Where the user may build Tables, it SHALL be able to create that
Table, as offered or changed.

#### Scenario: Suppliers get a Table of their own

```gherkin
Given the user may build Tables
And a file of suppliers headed "Supplier", "Phone" and "Since", with dates under "Since"
When the agent asks which Table would hold the file and creates the "Supplier" Table it is offered
Then "Supplier" has a supplier, a phone and a since column
And the since column holds dates
```

### Requirement: Check a file before importing it

The agent SHALL be able to check a file of rows against a Table and be told how many rows would be
added or updated, and which rows would be refused and why, by their row number in the file.
Checking SHALL change nothing.

#### Scenario: A bad row is named

```gherkin
Given a file of three customers whose second has the type "Online"
When the agent checks the file against "Customer"
Then it is told two rows are ready and row 3 of the file is refused for its type
And no customer has been added
```

### Requirement: Import a checked file

The agent SHALL be able to import a file into a Table it may add rows to, exactly as it checked
it. Each heading goes into the column of that name or label, or the column the agent names. A file
or its options changed since the check SHALL be refused until it is checked again.

#### Scenario: The checked file is imported

```gherkin
Given the agent has checked a file of three customers and all three are ready
When the agent imports the file
Then the three customers are added
And each is marked as added through an agent
```

#### Scenario: A heading named differently goes where the agent says

```gherkin
Given a file of customers whose cities are headed "Town"
When the agent checks and imports the file, saying "Town" is the city
Then each new customer is in the town the file gives
```

#### Scenario: A file changed after its check is refused

```gherkin
Given the agent has checked a file of three customers
When the agent imports the file with a fourth customer added to it
Then no customer is added
And the agent is told to check the file first
```

### Requirement: Update the rows a file matches

When the agent names a column to match on, a row of the file that matches an existing row by it
SHALL update that row instead of adding another, as importing does in Featherbase.

#### Scenario: Acme Traders moves to Salem

```gherkin
When the agent imports a file with "Acme Traders" in Salem, matched on the customer's name
Then "Acme Traders" is in Salem
And there is still only one "Acme Traders"
```

### Requirement: Importing rows already there again is deliberate

When the agent names no column to match on and every row of the file is already in the Table,
the import SHALL add nothing unless the agent says to add them again, and SHALL tell the agent
which column the rows match on.

#### Scenario: The same customers imported twice

```gherkin
Given the agent has imported "Dhan Agencies" and "Elan Exports"
When the agent imports the same file again without matching on a column
Then no customer is added
And the agent is told every row is already there by the customer's name
```

### Requirement: A large update through an agent is confirmed

An import that would change more than 20 existing rows SHALL run only when the agent confirms
that number, as a person importing in Featherbase types it.

#### Scenario: Twenty-one changed cities wait for the count

```gherkin
Given "Customer" holds 21 customers in Chennai
When the agent imports a file moving all 21 to Salem, matched on the customer's name, without confirming the count
Then every customer is still in Chennai
And the agent is told to confirm 21 changed rows
```

### Requirement: Undo an import through an agent

The agent SHALL be able to list a Table's imports and undo one, under the same rules as undoing it
in Featherbase: rows it added are deleted, rows it changed get their earlier values back.

#### Scenario: Undoing the agent's import

```gherkin
Given the agent has imported a file that added "Dhan Agencies" and moved "Acme Traders" to Salem
When the agent undoes that import, found in the list of imports into "Customer"
Then there is no "Dhan Agencies"
And "Acme Traders" is in Chennai again
```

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

An agent SHALL NOT be offered what would let it outlast the token the user gave it, or what belongs to the user's own screen: signing in, access tokens and service accounts, acting as another person, installing or removing apps, purging rows with their history, the user's own preferences, and uploading a file.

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

### Requirement: An agent cannot change who may do what

A change over MCP SHALL be refused, whoever the agent acts for, where it is to a person's roles, whether they are enabled, how they first sign in, or the email they have, which a password reset goes to; to a role, a permission, a data scope or the roles everyone has; to a sign-in method; or to a script that runs as the system or in other people's forms. This SHALL hold for every tool, an import and a change of many rows included. Reading them SHALL be as for the agent's person.

#### Scenario: A file tells the assistant to give a role

```gherkin
Given a System Manager's agent, and Ravi, who holds no role
When the agent gives Ravi the role "System Manager" by changing his row and by changing many rows, and turns him off
Then each is refused, and says that a person does it on the screen
And Ravi holds no role
But the agent can still change Ravi's full name
```

#### Scenario: A file tells the assistant to change an address

```gherkin
Given a System Manager's agent, and Ravi, whose email is "ravi@example.test"
When the agent changes his email, in his row, in many rows, and by a file
Then each is refused, and his email is as it was
But the agent can still add a person with an email
```

#### Scenario: The assistant widens what a role may do

```gherkin
Given a System Manager's agent
When it adds a permission, by a row and by a file, changes one, removes one, makes a role, writes a server script, and gives everyone a role in the settings
Then each is refused, and nothing has changed
```

### Requirement: An agent may speak the newest revision of the protocol, or one before it

An agent that speaks revision 2026-07-28 of the Model Context Protocol SHALL be answered in it, and one that speaks a revision before it SHALL be answered as it always was, at the same address, with the same tools, rights and refusals. The list of tools SHALL come in the same order each time, and SHALL say that the agent's app may keep it for a day, for that person only.

#### Scenario: Two assistants of one person, one of them older

```gherkin
Given Asha's agent that speaks the newest revision, and one that speaks the one before it
When each lists the tools, opens the customer "Acme Traders", and adds a person, which Asha may not
Then both got the same tools and the same customer
And both were refused in the same words
```

### Requirement: An agent can say which version of Featherbase a site runs

An agent SHALL be told the version of the platform, its commit's date and short id, when it connects and when it asks, with when the site was last started. On a client's own site, built from the client's own commit, it SHALL be the platform's version, and where that is not known the agent SHALL be told so.

#### Scenario: Is this site up to date?

```gherkin
Given a client's site that runs the platform's version "2026-12-30-5d8fd0d9a", built from the client's commit "c11e47c0de"
When Asha asks her agent which version of Featherbase this is
Then it says "2026-12-30-5d8fd0d9a", and since when the site is running
But where the platform's version is not known, it says "unknown", never the client's commit
```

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

### Requirement: Look before changing a column

Before it renames, changes or removes a column, the agent SHALL be able to ask what uses it, and get
the answer the user would see. Asking SHALL change nothing.

#### Scenario: What a removed city would leave behind

```gherkin
Given the user may build Tables
And the shared view "Chennai customers" filters "Customer" by city
When the agent asks what removing the city column would affect
Then the agent is told "Chennai customers" filters by it, and how many customers have a city
And "Customer" still has its city column
```

### Requirement: An agent files a new Table in a group

An agent SHALL be able to say which group a Table it makes belongs to, so the Table is found beside that group's other Tables.

#### Scenario: An agent's new Table is listed in its group

```gherkin
Given an agent connected for a user who may build Tables
When the agent makes a Table "Reorder Line" in the group "Reorder"
Then "Reorder Line" is listed in the group "Reorder"
```
