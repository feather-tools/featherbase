## ADDED Requirements

### Requirement: Attach files where people comment

Whoever may add a file to a record SHALL be able to drop it anywhere on the record's comments and history, paste it into the box to write in, or pick it there. The file SHALL be on the record at once, and the box SHALL open to write about it. The comment then sent SHALL show the files it is about. A comment SHALL name only files on its own record, and which ones SHALL NOT change once it is written.

#### Scenario: Asha comments on a file she drops

```gherkin
Given Asha has the order "Racks" open
When she drops "quote.txt" on its comments and history, and posts "The price is final"
Then "quote.txt" is one of the files of "Racks"
And "The price is final" shows "quote.txt" under it
And looking at the files alone still shows it
```

### Requirement: Files are part of the history

A file on a record that no comment is about SHALL be in its history, with who attached it and when, for everyone who may see the file. The user SHALL be able to look at the files alone, with the comments about them.

#### Scenario: Asha leaves a file without a comment

```gherkin
Given Asha has the order "Racks" open, with the comment "Which supplier?"
When she drops "quote.txt" on its comments and history, and writes nothing
Then the history says that Asha attached "quote.txt"
And looking at the files alone leaves out "Which supplier?"
```
