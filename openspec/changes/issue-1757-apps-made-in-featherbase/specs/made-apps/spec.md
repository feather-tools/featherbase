## ADDED Requirements

### Requirement: Make an app inside Featherbase

A person who may build Tables SHALL be able to make an app inside Featherbase by giving it a title. The app SHALL be listed where people switch between apps and SHALL open in its own workspace, with its own sidebar. Anyone else SHALL be refused.

#### Scenario: A new app opens its own workspace

```gherkin
Given the user may build Tables
When the user makes an app titled "Shop Planning"
Then the app "Shop Planning" is listed among the apps
And opening it shows its own sidebar, with nothing in it yet
And it offers a new page, a new Table, an import and an existing page or Table
```

#### Scenario: Someone who may not build cannot make an app

```gherkin
Given a viewer who may not build Tables
When the viewer makes an app titled "Shop Planning"
Then the save is refused
And no app is made
```

### Requirement: The builder chooses what the sidebar shows

The sidebar of an app made inside Featherbase SHALL show the pages and Tables its builder put there, in the builder's order and under the builder's labels. Taking an item off the sidebar SHALL NOT delete the page or the Table.

#### Scenario: A new page is listed in the app's sidebar

```gherkin
Given the user has the app "Shop Planning" open
When the user adds a new page titled "Reorder Plan"
Then the page opens inside the app
And "Reorder Plan" is in the app's sidebar
```

#### Scenario: An existing Table is added to the sidebar

```gherkin
Given a Table "Reorder Line"
And the user has the app "Shop Planning" open
When the user adds the existing Table "Reorder Line"
Then "Reorder Line" is in the app's sidebar
And opening it shows its rows inside the app
```

#### Scenario: An item taken off the sidebar is not deleted

```gherkin
Given the app "Shop Planning" with the page "Reorder Plan" in its sidebar
When the user takes "Reorder Plan" off the sidebar
Then "Reorder Plan" is not in the app's sidebar
And the page "Reorder Plan" is still there
```

### Requirement: A person stays in the app

Opening a Table, a record, the Table builder or the import from inside an app made in Featherbase SHALL keep the person in that app: its sidebar and its name stay.

#### Scenario: Opening a row keeps the app around it

```gherkin
Given the app "Shop Planning" with the Table "Reorder Line" in its sidebar
When the user opens the row "Notebook A5" from the app
Then the row is shown
And the app's sidebar is still there
```

### Requirement: An app is open to those it is opened to

An app made inside Featherbase SHALL be listed for its builders always, and for everyone else only once it is open to everyone. What a person may read or change inside it is decided by their roles, never by the app.

#### Scenario: A viewer sees an app only once it is open to everyone

```gherkin
Given the app "Shop Planning", open only to its builders
Then a viewer does not see "Shop Planning" among the apps
When the app is opened to everyone
Then the viewer sees "Shop Planning" among the apps
```

### Requirement: Save an app as code

A builder SHALL be able to save an app made inside Featherbase as a folder of code: its manifest, its Tables, and each page as the same file. Installing that folder SHALL put the installed app in the made app's place, with the Tables' rows as they were.

#### Scenario: The folder holds each page unchanged

```gherkin
Given the app "Shop Planning" with the page "Reorder Plan" and the Table "Reorder Line"
When the user saves the app as code
Then the folder holds the page "Reorder Plan" as it was written
And the folder's manifest names the Table "Reorder Line" with its columns
```

#### Scenario: The installed app takes the made app's place and keeps its rows

```gherkin
Given the app "Shop Planning" with the Table "Reorder Line", which holds the row "Notebook A5"
When the app is saved as code and that code is installed
Then "Shop Planning" is listed among the apps once
And the row "Notebook A5" of "Reorder Line" is still there
```
