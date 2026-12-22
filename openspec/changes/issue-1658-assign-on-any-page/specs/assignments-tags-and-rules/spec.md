# Assignments, Tags and Rules

## ADDED Requirements

### Requirement: See who a row is assigned to

Everyone who can open a row SHALL see the names of the people it is assigned to, even if they may not look people up. Someone who can't open the row SHALL NOT learn who it is assigned to.

#### Scenario: A reader sees who the row is assigned to

```gherkin
Given a Task assigned to Priya
And a user who can open the Task but may not look people up or see to-do lists
When the user asks who the Task is assigned to
Then the answer is Priya's name and nothing else about Priya
```

#### Scenario: Someone who can't open the row learns nothing

```gherkin
Given a Task assigned to Priya
And a user who can't open the Task
When the user asks who the Task is assigned to
Then the user is refused
```

### Requirement: Assign a row on any package's page

A package's page SHALL be able to show who a row is assigned to and let the user assign it, with nothing for the package to declare. It is the same list as in Featherbase's own screens, and the same people may assign.

#### Scenario: A row assigned on a package's page is assigned in the Admin too

```gherkin
Given a Task of the app "other", whose Table offers assigning
When the user assigns the Task to Priya on the app's page
Then the Admin's form for the Task shows it is assigned to Priya
And Priya is told
When the user assigns the Task to Alex in the Admin
Then the app's page shows Priya and Alex
And Alex is told
```

#### Scenario: Someone who may not assign only sees the names

```gherkin
Given a Task of the app "other" assigned to Priya
And a user who can open the Task but whose role does not let them assign
When the user opens the Task on the app's page
Then the user sees Priya's name and no way to assign the Task
```
