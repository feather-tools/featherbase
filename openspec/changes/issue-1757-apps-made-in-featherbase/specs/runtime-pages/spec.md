## MODIFIED Requirements

### Requirement: Save a screen as a page

A person who may build Tables SHALL be able to save a screen as a page: one React component in one file. The page SHALL open inside Featherbase as soon as it is saved, with nothing deployed. Anyone else SHALL be refused.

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

### Requirement: A page of its own markup still uses the platform

A page SHALL be able to draw anything with its own components, and they SHALL be able to read rows, save them and open records through Featherbase, as the person looking.

#### Scenario: A page's own button saves through the platform

```gherkin
Given a published page "Reorder Plan" that draws its own cards from "Reorder Line"
When the user presses the page's own button on the card "Notebook A5"
Then the row "Notebook A5" of "Reorder Line" has 760 planned
```

## REMOVED Requirements

### Requirement: A wrong tag is refused and every mistake is named

**Reason**: A page has no tags any more: it is a React component.

**Migration**: See "A page that cannot be drawn is refused and every mistake is named".

## ADDED Requirements

### Requirement: A page that cannot be drawn is refused and every mistake is named

Featherbase SHALL check a page when it is saved. A file that does not compile, an import from anywhere but React and the platform's own two packages, and a Table that is not there SHALL be refused, each named with its line, and nothing SHALL be saved.

#### Scenario: Two mistakes are both named

```gherkin
Given the user may build Tables
When the user saves a page that imports from somewhere else and lists a Table that is not there
Then the save is refused
And the refusal names the import, with its line
And the refusal names the Table that is not there, with its line
And no page is saved
```

#### Scenario: A page that does not compile is told where

```gherkin
Given the user may build Tables
When the user saves a page with a tag left open
Then the save is refused
And the refusal names the line
```

### Requirement: A page is written as an app's page is

A page SHALL use only what an app's page may use, so that it can be put in an app's folder unchanged.

#### Scenario: The page to start from is an app's page

```gherkin
Given the page an agent is given to start from
Then it imports only from React and the platform's own two packages
And it draws the platform's list with pieces taken off, a column and a button of its own
```
