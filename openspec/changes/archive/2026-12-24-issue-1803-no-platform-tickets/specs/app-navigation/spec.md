# App navigation

## MODIFIED Requirements

### Requirement: Opening a record keeps the person in the app

A record shown on an app's page SHALL open on the app's own page for it, where the app has one. Otherwise it SHALL open inside the app the person is in, whoever made its Table, with what they were looking at still there; from a dialog that covers the page, in a new tab of that app. An app declares nothing for this.

#### Scenario: Open a person from a repair

```gherkin
Given Anjali has reported a repair, and a System Manager is reading it in Repairs
When the System Manager opens Anjali's name
Then Anjali's record is shown
And the System Manager is still in Repairs, with the repair as it was
```

#### Scenario: Close the record

```gherkin
Given a System Manager has opened Anjali's record from her repair in Repairs
When they close the record
Then only the repair is shown
And the keyboard is back on Anjali's name
```

### Requirement: Only a person's permissions decide whether a record opens

A record's name on an app's page SHALL be a link for everyone who may read the record, whether or not they can use the Admin. For anyone else it SHALL be plain text. An opened record shows only what the person may read.

#### Scenario: Someone who can't use the Admin opens a person from a repair

```gherkin
Given Anjali has reported a repair, everyone may read people, and Anjali can't use the Admin
When Anjali opens her own name from the repair in Repairs
Then her record is shown, still in Repairs
And nothing there leads to the Admin
```

#### Scenario: Someone who may not read people sees a name as plain text

```gherkin
Given Anjali has reported a repair, and may not read people
When Anjali opens the repair in Repairs
Then the reporter's name is plain text
```

#### Scenario: A link from a colleague to a record the person may not read

```gherkin
Given Anjali may not read people
When Anjali follows a colleague's link to a person's record in Repairs
Then she is told she can't see the record, and not whose it is
```

### Requirement: Follow a record's links and come back

A record opened from another record SHALL take its place, still inside the app, and the person SHALL be able to go back one record at a time, with the browser's own Back too.

#### Scenario: From one person's record to another and back

```gherkin
Given Anjali's record says Bala's replaced it, and a System Manager has opened it from her repair in Repairs
When they open Bala's record from Anjali's
Then Bala's record is shown, still in Repairs
When they go back
Then Anjali's record is shown
When they go back with the browser
Then only the repair is shown
```

### Requirement: Give the record the whole page

The user SHALL be able to give an open record the app's whole page, with the app's own navigation still there. Going back returns them to where they were.

#### Scenario: Read a person on the whole page

```gherkin
Given a System Manager has opened Anjali's record from her repair in Repairs
When they give the record the whole page
Then Anjali's record has the page, still in Repairs
When they go back
Then the repair is shown as it was
```

### Requirement: An open record has an address

An open record SHALL stay open when the page is loaded again, and its address SHALL open the same record in the same app for anyone who may read it. A new tab or window opens the same address.

#### Scenario: Load the page again

```gherkin
Given a System Manager has opened Anjali's record from her repair in Repairs
When they load the page again
Then Anjali's record is still open beside her repair
```

### Requirement: The platform's own links keep the person in the app

On an app's page, a record chosen in the platform's search, Recently Opened or Starred SHALL open inside that app.

#### Scenario: Open a record from the search

```gherkin
Given a System Manager is in Repairs
When they search for "Lakeside" and choose the store
Then the store's record is shown, still in Repairs
```
