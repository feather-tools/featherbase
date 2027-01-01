# Tables and Fields

## ADDED Requirements

### Requirement: See what uses a column before changing it

Beside a column the user may rename, change or remove, the user SHALL see what uses it, such as a
saved view that filters by it or a rule that checks it, each one a link that opens it, and how many
rows hold a value. What can't be known, such as an app's own code that reads the column, SHALL be
said too.

#### Scenario: A city that a view and a rule depend on

```gherkin
Given "Customer" has a "city" column, filled in on two of its three rows
And the shared view "Chennai customers" filters by city
And an email rule is sent when the city becomes "Chennai"
When the user opens the city column in the table's settings
Then the user sees that 2 rows hold a city
And the view and the email rule are listed, each a link that opens it
```

#### Scenario: A column nothing uses

```gherkin
Given "Customer" has a "nickname" column that nothing uses and no row fills in
When the user opens the nickname column in the table's settings
Then the user is told nothing was found that uses it
And the user is told an app's own code may still read it
```

### Requirement: A column's uses say what a rename leaves behind

Each use of a column SHALL say whether it follows a rename or keeps the old name, so the user knows
what to change by hand.

#### Scenario: The saved view keeps the old name

```gherkin
Given "Customer" rows are named by their "city" column
And the shared view "Chennai customers" filters by city
When the user asks what uses the city column
Then the table's own naming is listed as following a rename
And "Chennai customers" is listed as keeping the old name
```

### Requirement: A column's uses stay within what the user may see

The list SHALL name only what the user may open. When something else uses the column, the list SHALL
say that there is more, without saying what.

#### Scenario: A rule the user may not open

```gherkin
Given a clerk may read "Customer" but not email rules
And the shared view "Chennai customers" filters by city
And an email rule is sent when the city becomes "Chennai"
When the clerk asks what uses the city column
Then "Chennai customers" is listed
And the email rule is not named
And the clerk is told that something they may not see also uses it
```

### Requirement: Removing a column asks with what uses it

Before a column is removed, the question SHALL show what uses it, and first of all what the removal
would be refused for. The list itself never stands in the way: the user decides.

#### Scenario: Removing a city a view filters by

```gherkin
Given the shared view "Chennai customers" filters by city
When the user starts to remove the city column
Then the question lists "Chennai customers"
And the user can still remove the column
```

#### Scenario: Removing a city another column needs

```gherkin
Given the "street" column of "Customer" needs the city filled in first
And the shared view "Chennai customers" filters by city
When the user starts to remove the city column
Then the question says first that the street column stops the removal
And "Chennai customers" is listed after it
```
