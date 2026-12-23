# Personal Preferences

## Purpose

A user's language follows them, not the device they're on, so switching
computers never means switching languages. The theme is covered in
admin-ui-feedback and not repeated here.

## Requirements

### Requirement: Choose a language

A user's language SHALL be a choice stored on their own account, and the Admin's own text — labels, buttons,
messages — SHALL appear in it on every later sign-in, on any device. No translation ships yet, so the Admin SHALL show
no language picker; the stored choice and the translation catalog keep working, so a picker can return when a
translation does (Siraj, 24-Oct-2026).

#### Scenario: Switch language

- **WHEN** the user's stored language changes to French
- **THEN** the Admin's own text appears in French right away

#### Scenario: No picker while no translation ships

- **WHEN** the user opens the Admin, on a phone or a computer
- **THEN** the header and the account menu show no language picker, and the Admin's text is in English

#### Scenario: A language follows the user

- **WHEN** a user whose stored language is French signs in on a different computer
- **THEN** the Admin is in French there too, with no need to choose it again

### Requirement: An untranslated word falls back to the original

If a piece of text has no translation yet in the user's chosen language, the
user SHALL see it in its original language rather than a blank or an error.

#### Scenario: Missing translation

- **WHEN** the interface shows a word that has never been translated into the
  user's language
- **THEN** the word appears in its original language, not blank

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
