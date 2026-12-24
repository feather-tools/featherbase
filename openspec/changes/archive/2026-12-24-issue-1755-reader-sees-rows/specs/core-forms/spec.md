## ADDED Requirements

### Requirement: A read-only row shows its lists of rows

On a row the user can only read, each list of rows it holds SHALL show as rows under their column names, each value by its type and each linked record by its name, with nothing to change, add or remove them. A column of the list that the user may not read SHALL be left out.

#### Scenario: A reader opens a glossary term

- **WHEN** someone who may only read glossary terms opens a term that names two words to avoid
- **THEN** both words are listed under the column Word, as a System Manager sees them, and nothing there can be changed
