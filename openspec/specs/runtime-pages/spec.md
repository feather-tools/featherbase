# runtime-pages Specification

## Purpose
A page is a screen saved as one HTML file and drawn inside Featherbase at once, with nothing deployed. It places the platform's own list and form, takes pieces off them, adds to them, or draws everything itself, so a screen can be tried and changed while people look at it.

## Requirements

### Requirement: Save a screen as a page

A person who may build Tables SHALL be able to save a screen as a page, one HTML file. The page SHALL open inside Featherbase as soon as it is saved, with nothing deployed. Anyone else SHALL be refused.

#### Scenario: The saved page opens with its heading

```gherkin
Given the user may build Tables
When the user saves a page titled "Reorder Plan" that holds one line of text
Then opening the page shows the heading "Reorder Plan" and that line of text
```

#### Scenario: Someone who may not build is refused

```gherkin
Given a viewer who may not build Tables
When the viewer saves a page titled "Reorder Plan"
Then the save is refused
And no page is saved
```

### Requirement: A page places the platform's own list and takes pieces off it

A page SHALL be able to place the platform's list of a Table, with everything that list does. The page SHALL be able to take named pieces off it, such as bulk edit or the views menu, and the rest SHALL work as before.

#### Scenario: A list without bulk edit

```gherkin
Given a published page "Reorder Plan" that lists "Reorder Line" without bulk edit
When the user opens the page
Then the user sees the item "Notebook A5"
And there is no box to tick beside it
And the user can still search the list
```

### Requirement: A page adds to the platform's list

A page SHALL be able to add buttons and columns of its own to the platform's list. A button that saves values SHALL save the row as the person who pressed it, through the row's own checks, and a refusal SHALL be shown to them.

#### Scenario: A button on each row saves it

```gherkin
Given a published page "Reorder Plan" with a button "Accept" that sets 760 planned
When the user presses "Accept" on "Notebook A5"
Then the row "Notebook A5" of "Reorder Line" has 760 planned
```

#### Scenario: A viewer who may not change the row is told so

```gherkin
Given a published page "Reorder Plan" with a button "Accept" that sets 760 planned
And a viewer who may read "Reorder Line" but not change it
When the viewer presses "Accept" on "Notebook A5"
Then the viewer is told they may not change it
And the row "Notebook A5" of "Reorder Line" still has nothing planned
```

#### Scenario: A column the page works out

```gherkin
Given a published page "Reorder Plan" with a column "Still To Plan" worked out by the page
When the user opens the page
Then "Notebook A5" shows 760 still to plan
```

### Requirement: A page of its own markup still uses the platform

A page SHALL be able to draw anything with its own HTML, style and script, and its script SHALL be able to read rows, save them and open records through Featherbase, as the person looking.

#### Scenario: A page's own button saves through the platform

```gherkin
Given a published page "Reorder Plan" that draws its own cards from "Reorder Line"
When the user presses the page's own button on the card "Notebook A5"
Then the row "Notebook A5" of "Reorder Line" has 760 planned
```

### Requirement: A page shows rows as the person looking

A page SHALL show the rows of a Table only as far as the person looking at it may read them. Where it would show rows they may not read, it SHALL say so in their place and still show everything else.

#### Scenario: A viewer sees the rows they may read

```gherkin
Given a published page "Reorder Plan" that lists the rows of "Reorder Line"
And a viewer who may read "Reorder Line"
When the viewer opens the page
Then the viewer sees the item "Notebook A5"
```

#### Scenario: The heading shows without the rows

```gherkin
Given a published page "Reorder Plan" that lists the rows of "Reorder Line"
And a viewer who may not read "Reorder Line"
When the viewer opens the page
Then the viewer sees the heading "Reorder Plan"
And the viewer is told they may not see those rows
And the viewer does not see the item "Notebook A5"
```

### Requirement: A wrong tag is refused and every mistake is named

Featherbase SHALL check the tags of a page when it is saved. A tag that does not exist, a setting that is misspelled, and a Table or column that is not there SHALL be refused, each named with its line. What the page's own script does is not checked, and nor are the columns of a Table whose app is switched off or can't run.

#### Scenario: Two mistakes are both named

```gherkin
Given the user may build Tables
When the user saves a page with a tag that does not exist and a misspelled piece on another tag
Then the save is refused
And the refusal names the tag that does not exist, with its line
And the refusal names the misspelled piece, with its line
And no page is saved
```

#### Scenario: A column the Table does not have is named

```gherkin
Given a Table "Reorder Line" with no column "planed_qty"
When the user saves a page that lists "planed_qty" of "Reorder Line"
Then the save is refused
And the refusal says "Reorder Line" has no column "planed_qty"
```

#### Scenario: A page can be changed while one of its apps is off

```gherkin
Given a page that lists "Reorder Line" and a Table of an app
And that app is switched off
When the user changes the page's heading
Then the change is saved
```

### Requirement: A page changes in place

A change to a page SHALL be a draft beside the published page until it is published. Only people who may build Tables SHALL see the draft. To anyone else, a page that was never published is not there, exactly as an address with no page is not there.

#### Scenario: A change is seen by everyone only once it is published

```gherkin
Given a published page "Reorder Plan" that says "First plan"
When the user changes it to say "Second plan"
Then the user sees "Second plan" at its address
And a viewer still sees "First plan"
When the user publishes the change
Then the viewer sees "Second plan"
```

#### Scenario: An open page shows the change

```gherkin
Given the user has the page "Reorder Plan" open, and it says "First plan"
When an agent changes the page to say "Second plan"
Then the open page says "Second plan" without being opened again
```

#### Scenario: A draft is not there for a viewer

```gherkin
Given a draft page "Reorder Plan"
When a viewer who may not build Tables opens its address
Then the viewer is told nothing is there
```

#### Scenario: An address with no page says nothing is there

```gherkin
Given no page named "Reorder Plan"
When the user opens the address a page of that name would have
Then the user is told nothing is there
```

### Requirement: A page is listed with its group

A published page SHALL be listed in its group, where that group's Tables are. People who may build SHALL also find the group's drafts there, marked as drafts.

#### Scenario: A published page is listed in its group

```gherkin
Given a published page "Reorder Plan" in the group "Reorder"
When the user opens the group "Reorder"
Then the user sees "Reorder Plan" among the group's pages
```

#### Scenario: A builder sees the group's draft, marked

```gherkin
Given a draft page "Reorder Plan" in the group "Reorder"
When the user, who may build Tables, opens the group "Reorder"
Then the user sees "Reorder Plan" among the group's pages, marked as a draft
```

### Requirement: An agent builds a page through the same door

An agent connected for a person SHALL be able to read how a page is written, save one, change part of it, and read what went wrong when a person opened it. An agent's page is checked and refused exactly as a person's is.

#### Scenario: An agent reads the guide and saves a page

```gherkin
Given an agent connected for a user who may build Tables
When the agent asks how a page is written
Then the answer explains the platform's list and holds a page to start from
When the agent saves a page titled "Reorder Plan"
Then the agent is given the page's address
And the page is a draft
```

#### Scenario: An agent reads what went wrong

```gherkin
Given a page "Reorder Plan" whose script fails
When a person who may build opens it and it fails
Then the agent reads what went wrong with the page
```

### Requirement: An agent files a new Table in a group

An agent SHALL be able to say which group a Table it makes belongs to, so the Table is found beside that group's pages.

#### Scenario: An agent's new Table is listed in its group

```gherkin
Given an agent connected for a user who may build Tables
When the agent makes a Table "Reorder Line" in the group "Reorder"
Then "Reorder Line" is listed in the group "Reorder"
```

### Requirement: A page asks an installed app

A page's script SHALL be able to read from an installed app and run one of its actions, as the person looking. It SHALL be given what the app returned and nothing around it, as the app's own page is. When the app refuses, the page SHALL be given the app's words.

#### Scenario: A page shows what an app answered

```gherkin
Given an installed app that says which gifts a person can be given
And a published page "Reorder Plan" that lists the gifts the app says
When the user opens the page
Then the user sees "Apples" and "Books" among the gifts
```

#### Scenario: A page's button runs an app's action

```gherkin
Given an installed app that gives a person a gift
And a published page "Reorder Plan" with a button "Give Books" that asks the app to give them
When the user presses "Give Books"
Then the app has kept the gift
And the page shows what the app answered
```

#### Scenario: An app's refusal reaches the page

```gherkin
Given an installed app that refuses one of its gifts with the words "Not this one"
And a published page "Reorder Plan" with a button that asks the app for that gift
When the user presses the button
Then the page shows "Not this one"
```
