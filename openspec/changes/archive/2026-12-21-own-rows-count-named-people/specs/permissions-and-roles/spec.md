# Permissions And Roles

## ADDED Requirements

### Requirement: Own rows can include the rows that name a person

A grant limited to a person's own rows SHALL be able to name columns that link to a person. A row that names the person in one of them SHALL then count as their own, as the rows they created do. This holds wherever rows are listed, searched, opened, counted or changed.

#### Scenario: The person a task is given to can open and change it

```gherkin
Given a table "Errands" whose members reach only the errands they created or are named in under "Assigned to"
And Asha creates the errand "Book the hall" and assigns it to the user
When the user opens their list of errands
Then the user sees "Book the hall"
And the user can change it
```

#### Scenario: Someone else with the same role does not see it

```gherkin
Given a table "Errands" whose members reach only the errands they created or are named in under "Assigned to"
And Asha creates the errand "Book the hall" and assigns it to Bram
When the user, who is a member too, lists, counts, searches for and opens it
Then the user finds nothing, and opening it is refused
```

#### Scenario: An errand that names nobody is its creator's alone

```gherkin
Given a table "Errands" whose members reach only the errands they created or are named in under "Assigned to"
And Asha creates the errand "Book the hall" and assigns it to nobody
When the user, who is a member too, lists their errands
Then the user finds nothing
And Asha still sees "Book the hall"
```

#### Scenario: The person named may change it but not delete it

```gherkin
Given members may read and change the errands they created or are named in, and delete only those they created
And Asha creates the errand "Book the hall" and assigns it to the user
When the user changes it and then tries to delete it
Then the change is saved
And the deletion is refused
```

### Requirement: Access follows the person a row names

Access through a column that names a person SHALL follow the row as it is stored. When the row names someone else, the person named before SHALL lose it at once, the new person SHALL gain it, and its creator SHALL keep it.

#### Scenario: Handing an errand to someone else

```gherkin
Given Asha's errand "Book the hall" is assigned to the user
When Asha assigns it to Bram instead
Then the user can no longer list or open it
And Bram can open it
And Asha can still open it
```

#### Scenario: Nobody can name themselves into a row

```gherkin
Given Asha's errand "Book the hall" is assigned to Bram
When the user, who is a member too, tries to assign it to themselves
Then the change is refused
And the errand is still assigned to Bram
```

### Requirement: Only a link to a person can count

A grant SHALL count only columns of its own table that link to a person. An app whose definition names any other column SHALL be refused before anything is installed, naming that column.

#### Scenario: An app names a column that holds plain text

```gherkin
Given an app whose grant on "Errands" counts the people named in "note", a text column
When a System Manager tries to install the app
Then the app is refused, naming "note"
```

#### Scenario: The column is removed

```gherkin
Given Asha's errand "Book the hall" is assigned to the user
When a System Manager removes the column "Assigned to"
Then the user can no longer open the errand
And Asha can still open it
```
