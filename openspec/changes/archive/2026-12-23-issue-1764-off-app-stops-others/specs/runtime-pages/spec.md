# runtime-pages Specification

## MODIFIED Requirements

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
