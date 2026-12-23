## ADDED Requirements

### Requirement: A person's own choices in an app follow them

An app's page SHALL be able to read and save a person's own choice, such as how a list is laid out, with one call
each and nothing declared. The choice SHALL be the person's on every device. Two apps SHALL never overwrite each
other's choices, even under one name.

#### Scenario: A choice follows the person to another device

```gherkin
Given the apps "other" and "planner" are installed
When Asha saves the choice "layout" as "Tiles" on a page of "other"
Then a page of "other" on another device reads "Tiles" for Asha
And it reads nothing for Bala
And a page of "planner" reads nothing for Asha under the same name
```

### Requirement: A person's choices in an app are only their own

A person SHALL read and change only their own choices, which the server decides from the sign-in. While they view as
or act as someone else, the choices SHALL still be their own.

#### Scenario: Choices stay one's own while viewing as someone

```gherkin
Given Bala's choice "layout" in "other" is "Table" and the tester's is "List"
When the tester views as Bala
Then the page of "other" reads the tester's "List"
When the tester saves "Tiles" while viewing as Bala
Then the tester's choice is "Tiles" and Bala's is still "Table"
```

### Requirement: An app's choices stay small

A choice larger than 8 KB, or one that takes the person's choices for that app over 64 KB, SHALL be refused, and what
was kept SHALL stay.

#### Scenario: A choice that is too large is refused

```gherkin
Given Asha's choice "layout" in "other" is "Tiles"
When a page saves a choice "layout" of more than 8 KB for Asha
Then it is refused, saying how large a choice may be
And Asha's choice "layout" is still "Tiles"
```
