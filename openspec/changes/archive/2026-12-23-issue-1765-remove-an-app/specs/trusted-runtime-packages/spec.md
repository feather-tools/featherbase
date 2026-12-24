## REMOVED Requirements

### Requirement: Removing an app isn't offered yet

**Reason**: an app that was renamed or dropped could never leave a site.
**Migration**: switch the app off, then preview and confirm its removal.

## ADDED Requirements

### Requirement: Remove an app that is switched off

A System Manager SHALL be able to remove an app that is switched off, even when its code is no longer there. Everything the app created goes with it, for good.

#### Scenario: An app whose code is gone is removed

```gherkin
Given the user is a System Manager with an app that is switched off
And its Table holds two rows, one with a comment and a file
And the app's code is no longer delivered
When the user removes the app, typing its name
Then the app, its Table, its rows, the comment and the file are gone
And the access log says who removed it and how many rows its Table held
```

#### Scenario: An app that is on is not removed

```gherkin
Given the user is a System Manager with an app that is switched on
When the user asks to remove the app
Then the user is told to switch it off first
```

#### Scenario: Installing it again starts clean

```gherkin
Given the user has removed an app whose rows were numbered 1 and 2
When the user installs the app again and adds a row
Then the row is numbered 1
And nothing from before the removal is there
```

### Requirement: See what a removal does first

Before removing an app, a System Manager SHALL see what goes, what stays and what stands in the way, with nothing changed. A removal SHALL only follow the exact preview it was confirmed against.

#### Scenario: A row added after the preview asks for a new one

```gherkin
Given the user has previewed the removal of an app that is switched off
And one of its rows has changed since
When the user confirms that preview
Then the removal is refused and asks for a new preview
And every row is still there
```

### Requirement: A removal is refused while something depends on the app

Featherbase SHALL refuse to remove an app while another app's Table, or one made by hand, links to one of its Tables, or a view stands on one. The refusal names each of them.

#### Scenario: Another app links to it

```gherkin
Given the Visits app links to the Stores app's Table
And the Stores app is switched off
When the user previews the removal of the Stores app
Then the preview names the Visits app's link as what stands in the way
And removing the Stores app is refused
```

### Requirement: A removal takes only what the app created

A Table the app took over, and a role another app also uses, SHALL stay. So does every record of another app, even one that pointed at a removed row.

#### Scenario: A Table it took over is an ordinary Table again

```gherkin
Given the Places app took over the Table "Site", with three rows made before it
And the Places app is switched off
When the user removes the Places app
Then "Site" still has its three rows
And the user can add a fourth
```

#### Scenario: A renamed app leaves the old one behind

```gherkin
Given an app was renamed, so the old one and the new one are both installed
And both use the role "Asset Reader"
When the user removes the old app
Then the new app's Table and its rows are untouched
And people who hold "Asset Reader" can still read them
```
