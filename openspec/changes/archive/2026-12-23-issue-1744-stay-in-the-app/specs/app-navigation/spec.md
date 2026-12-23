# App Navigation

## REMOVED Requirements

### Requirement: A record on an app's page is a link only where the person can open it

**Reason**: A record now opens inside the app, for everyone who may read it (ADR 0033, #1744).
**Migration**: None. The next requirement replaces it.

## MODIFIED Requirements

### Requirement: A record opened inside an app is a recent place

A click on a record link that opens on the app's own page SHALL record that record, under the identity the Admin gives it. A record SHALL have one entry. On an app's page it SHALL open inside that app. Elsewhere it SHALL open on the app's own page for it, if it was last opened on one, and otherwise in the Admin for someone who can use the Admin and in the app for anyone else. A record link that opens the Admin or another site SHALL be left to where it goes. A record the server titles for no one SHALL be listed under the name its link showed (#1549).

#### Scenario: A record opened inside an app

- **WHEN** someone clicks a record link that opens the record on the app's own page
- **THEN** Recently Opened lists the record by its title, and choosing it opens the app's page for it

#### Scenario: A record only the app shows

- **WHEN** someone clicks the link of a record that only the app lets them read
- **THEN** Recently Opened lists it under the name the link showed

#### Scenario: One entry per record

- **WHEN** someone opens a record in the Admin, then clicks its link inside an app
- **THEN** Recently Opened has one entry for the record, which opens the app's page for it

## ADDED Requirements

### Requirement: Opening a record keeps the person in the app

A record shown on an app's page SHALL open on the app's own page for it, where the app has one. Otherwise it SHALL open inside the app the person is in, whoever made its Table, with what they were looking at still there. An app declares nothing for this.

#### Scenario: Open a person from a ticket

```gherkin
Given Anjali has raised a ticket, and a System Manager is reading it in Tickets
When the System Manager opens Anjali's name
Then Anjali's record is shown
And the System Manager is still in Tickets, with the ticket as it was
```

#### Scenario: Close the record

```gherkin
Given a System Manager has opened Anjali's record from her ticket in Tickets
When they close the record
Then only the ticket is shown
And the keyboard is back on Anjali's name
```

### Requirement: Only a person's permissions decide whether a record opens

A record's name on an app's page SHALL be a link for everyone who may read the record, whether or not they can use the Admin. For anyone else it SHALL be plain text. An opened record shows only what the person may read.

#### Scenario: Someone who can't use the Admin opens a person from a ticket

```gherkin
Given Anjali has raised a ticket, everyone may read people, and Anjali can't use the Admin
When Anjali opens her own name from the ticket in Tickets
Then her record is shown, still in Tickets
And nothing there leads to the Admin
```

#### Scenario: Someone who may not read people sees a name as plain text

```gherkin
Given Anjali has raised a ticket, and may not read people
When Anjali opens the ticket in Tickets
Then the requester's name is plain text
```

#### Scenario: A link from a colleague to a record the person may not read

```gherkin
Given Anjali may not read people
When Anjali follows a colleague's link to a person's record in Tickets
Then she is told she can't see the record, and not whose it is
```

### Requirement: Follow a record's links and come back

A record opened from another record SHALL take its place, still inside the app, and the person SHALL be able to go back one record at a time, with the browser's own Back too.

#### Scenario: From one person's record to another and back

```gherkin
Given Anjali's record says Bala's replaced it, and a System Manager has opened it from her ticket in Tickets
When they open Bala's record from Anjali's
Then Bala's record is shown, still in Tickets
When they go back
Then Anjali's record is shown
When they go back with the browser
Then only the ticket is shown
```

### Requirement: Give the record the whole page

The user SHALL be able to give an open record the app's whole page, with the app's own navigation still there. Going back returns them to where they were.

#### Scenario: Read a person on the whole page

```gherkin
Given a System Manager has opened Anjali's record from her ticket in Tickets
When they give the record the whole page
Then Anjali's record has the page, still in Tickets
When they go back
Then the ticket is shown as it was
```

### Requirement: An open record has an address

An open record SHALL stay open when the page is loaded again, and its address SHALL open the same record in the same app for anyone who may read it. A new tab or window opens the same address.

#### Scenario: Load the page again

```gherkin
Given a System Manager has opened Anjali's record from her ticket in Tickets
When they load the page again
Then Anjali's record is still open beside her ticket
```

### Requirement: Change an open record only with the right to

The user SHALL be able to change an open record in place only if they may change it. Leaving with changes not saved SHALL ask first.

#### Scenario: Correct a store's phone number

```gherkin
Given the store "Lakeside" is open in an app, and the user may change stores
When they correct its phone number and save
Then the store has the new number
```

#### Scenario: Someone who may only read the store

```gherkin
Given the store "Lakeside" is open in an app, and the user may only read stores
When they look for a way to change it
Then there is none
```

### Requirement: The platform's own links keep the person in the app

On an app's page, a record chosen in the platform's search, Recently Opened or Starred SHALL open inside that app.

#### Scenario: Open a record from the search

```gherkin
Given a System Manager is in Tickets
When they search for "Lakeside" and choose the store
Then the store's record is shown, still in Tickets
```
