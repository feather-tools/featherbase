# Glossary

## MODIFIED Requirements

### Requirement: Help where the word appears

A Table or column that a term describes SHALL offer that term's meaning where
its name appears, without leaving the page. An app's page SHALL be able to
offer the same help beside any word, by its Table, its column or the word
itself, with nothing declared. A Table, column or word with no term SHALL
offer nothing. The help SHALL link to the glossary only for a person who can
use the Admin, and from an app's page SHALL leave that page open. The term's
name SHALL open its record where any record on that page opens, for a person
who may read it.

#### Scenario: A column's meaning in place

- **WHEN** the user opens a shelf assignment and asks what its job field
  means
- **THEN** the "Shelf Lead" term opens beside the field, and the fields no
  term describes offer no help

#### Scenario: A word's meaning on an app's page

```gherkin
Given a shelf-planning app that defines "Shelf Lead" for a shelf assignment's job, and "Coverage"
And its page offers help beside "Job", "Coverage" and "Rota"
When Asha, who cannot use the Admin, opens the page
Then there is help beside "Job" and "Coverage", and none beside "Rota"
When she asks what "Job" means
Then the meaning of "Shelf Lead" opens on the page, with no link to the glossary
And "Shelf Lead" there is a link
When she opens it
Then the term's record is shown inside the app, and the help is closed
When a System Manager asks the same
Then the help links to "Shelf Lead" in the glossary, which opens in a new tab
```
