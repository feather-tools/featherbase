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

A page of an app, or of the Admin, SHALL be able to remember a person's own choice, such as how a list is laid out, as
simply as any other state of the page and with nothing declared. The choice SHALL be the person's on every device. Two
apps SHALL never overwrite each other's choices, even under one name. Only what the person picks SHALL become their
choice; what a link or the page itself sets SHALL be shown and not kept.

#### Scenario: A choice follows the person to another device

```gherkin
Given the apps "other" and "planner" are installed
When Asha saves the choice "layout" as "Tiles" on a page of "other"
Then a page of "other" on another device reads "Tiles" for Asha
And it reads nothing for Bala
And a page of "planner" reads nothing for Asha under the same name
```

#### Scenario: A choice made in the Admin follows the person too

```gherkin
Given Asha collapsed the sidebar and chose the cards view of the table builder
When she signs in on another device
Then the sidebar is collapsed there
And the table builder opens in the cards view
And both are as they were at first for Bala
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
was kept SHALL stay. A choice kept for each list or record SHALL count as one: past 8 KB the ones saved longest ago
make room for the newest.

#### Scenario: A choice that is too large is refused

```gherkin
Given Asha's choice "layout" in "other" is "Tiles"
When a page saves a choice "layout" of more than 8 KB for Asha
Then it is refused, saying how large a choice may be
And Asha's choice "layout" is still "Tiles"
```

#### Scenario: A choice kept for each record makes room for the newest

```gherkin
Given Asha's choice "width" in "other" is kept for each record she opens
When she has made it for more records than there is room for
Then the newest are kept
And the oldest is gone
And her other choices in "other" are untouched
```

### Requirement: A page opens with the choice in place

A page SHALL be drawn with the person's choice from the start when the browser has shown it to them before, in any tab,
on the same page or another of the same app. A browser that hasn't SHALL show the page's start value until the choice
arrives. When a person signs out, the browser SHALL forget their choices, also when it continues as another account.

#### Scenario: The choice is there before the answer

```gherkin
Given Asha chose "Tiles" for "layout" on a page of "other"
When she opens the page again in a new tab, and the answer is slow
Then the page shows "Tiles" from its first drawing
```

#### Scenario: A browser that has not seen the choice

```gherkin
Given Asha chose "Tiles" for "layout" on a page of "other"
When she opens the page in another browser, and the answer is slow
Then the page shows its start value "List"
And it shows "Tiles" once the answer has come
```

#### Scenario: A choice that arrives late does not change the page under the person

```gherkin
Given Asha chose "Tiles" for "layout" on a page of "other"
When she opens the page in another browser, the answer is slow, and she clicks on the page
Then the page still shows its start value "List" once the answer has come
And the next page of "other" shows "Tiles"
```

#### Scenario: Signing out forgets the choices

```gherkin
Given Asha and Bala are both signed in on a browser that has shown their choices
When Asha signs out and the browser continues as Bala
Then nothing of Asha's choices is left in the browser
And Bala's are still there
And when Bala signs out too, nothing of his is left either
```

### Requirement: The last choice wins and none is lost

When a person changes a choice several times, the last one SHALL be kept, and it SHALL be saved once it has come to
rest, or at once when the page is hidden or left. A choice that couldn't be saved, because the connection failed or the
page was left too soon, SHALL stay on the screen without a message, hold up no other, and be saved when the connection
is back, with the next choice, or by the next page of the app in that tab.

#### Scenario: A choice changed without a pause is saved once it rests

```gherkin
Given a page of "other" shows Asha's choice "layout"
When it changes many times within a second and comes to rest at "Tiles"
Then it is saved once, as "Tiles"
```

#### Scenario: Three quick changes

```gherkin
Given a page of "other" shows Asha's choice "layout"
When she picks "Table", "Tiles" and "List" while the first is still being saved
Then the page shows "List"
And another device reads "List"
```

#### Scenario: A choice made while the connection is down

```gherkin
Given a page of "other" shows Asha's choice "layout"
When she picks "Tiles" while the connection is down
Then the page shows "Tiles"
And it is saved once the connection is back
```

### Requirement: A choice the page no longer understands is left aside

When what was kept is not something the page can show, such as a layout that has since been removed, the page SHALL show
its start value.

#### Scenario: A layout that has been removed

```gherkin
Given Asha's choice "layout" in "other" is "Mosaic", which the page no longer has
When she opens the page
Then it shows its start value "List"
```
