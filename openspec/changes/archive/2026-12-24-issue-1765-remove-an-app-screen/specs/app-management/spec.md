## ADDED Requirements

### Requirement: Remove a switched-off app from the Apps page

A System Manager SHALL be able to remove an installed app that is switched off from the Apps page, after seeing what goes, what stays and what changes, and typing the app's name. What stands in the way names each record that stays as a link, where the user may open it.

#### Scenario: A switched-off app is removed with its data

```gherkin
Given the user is a System Manager with an app that is switched off
And its Table holds two rows
When the user chooses Remove App on the Apps page
Then the page says two rows are deleted for good, and lists what goes and what stays
When the user types the app's name and confirms
Then the Apps page says the app was removed
And the app is no longer shown as installed
```

#### Scenario: Something stands in the way

```gherkin
Given another app links to a Table of an app that is switched off
When the user opens the page to remove that app
Then the page names the link that stands in the way
And the Table it is in is a link that opens it
And there is no way to confirm the removal
```

#### Scenario: Something changed since the page was read

```gherkin
Given the user has read what removing a switched-off app does
And one more row was added since
When the user types the app's name and confirms
Then nothing is removed
And the page says something changed, shows the new number of rows and asks for the name again
```

#### Scenario: The user leaves while the app is being removed

```gherkin
Given the user has confirmed the removal of an app and it is not finished
And the user has gone to another page
When the removal finishes
Then the user is told that the app was removed
And the user is still on the page they went to
```

#### Scenario: An app that is on can't be removed from the page

```gherkin
Given the user is a System Manager with an app that is switched on
When the user opens the page to remove that app
Then the user is told to switch it off first, with a way back to the Apps page
```
