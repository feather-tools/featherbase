# Files and Sharing

## ADDED Requirements

### Requirement: Everyone who can open a record sees its files

Whoever can open a record SHALL see the files on it and open them, without any access to files in general. Someone who can't open the record SHALL be able to neither list its files nor open a private one, even with its address. A file kept in one of the record's fields that the user may not read SHALL be left out of the list.

#### Scenario: A reader of the record sees its files

```gherkin
Given the private file "quote.pdf" on the order "SO-0001"
And the user may read the order but has no access to files in general
When the user looks at the order's files
Then "quote.pdf" is listed and opens
And the user is not offered to add or remove a file
```

#### Scenario: Someone who can't open the record

```gherkin
Given the private file "quote.pdf" on the order "SO-0001"
And the user can't open the order
When the user asks for the order's files, and for "quote.pdf" by its address
Then both are refused
```

### Requirement: A record's files are the same on every page

A package's page SHALL be able to show a record's files with the platform's own component, and declare nothing to do it. The files it shows and the changes made there SHALL be the same as in the Admin.

#### Scenario: A file added on a package's page and one added in the Admin

```gherkin
Given a Task of the app "other", whose Table offers files
When "photo.png" is added to the Task on the app's page
Then the Admin's form for the Task lists "photo.png"
When "notes.txt" is added to the Task in the Admin
Then the app's page lists "photo.png" and "notes.txt"
When "photo.png" is removed on the app's page
Then the Admin's form for the Task lists only "notes.txt"
```

### Requirement: A file added to a record is private

A file added from a record's list of files SHALL be private, so it opens only for someone who can open the record.

#### Scenario: Following the address signed out

```gherkin
Given the user added "notes.txt" to a Task from its list of files
When someone who is not signed in follows the file's address
Then it does not open
```
