## MODIFIED Requirements

### Requirement: Starring a row does not move it

A list SHALL keep its order when the user stars a row in it, unless the user has chosen Starred First for that list.

#### Scenario: A starred row stays where it was

```gherkin
Given a list of tasks with "Call the electrician" second
When the user stars "Call the electrician"
Then it is still second in the list
```

## ADDED Requirements

### Requirement: Every app's list has the star

The shared list SHALL show the user's own star on every row of a Table, in every app, with nothing for the app to set up.

#### Scenario: Star a Job in an app that sets nothing up

```gherkin
Given the app "planner", which only names its Table of Jobs, with "Paint the fence" and "Fix the gate"
When the user stars "Fix the gate" in its list
Then "Fix the gate" is among the user's starred records
And the list keeps its order, and no Job is opened by it
And the Job opened beside the list shows it too
```

### Requirement: The starred rows can come first

The user SHALL be able to have the rows they starred before the others in a list. Each part SHALL keep the list's order or the sort chosen, and in a grouped list this SHALL hold in each group. The choice SHALL be the user's own, for that list, and remembered.

#### Scenario: Put one Job on the top

```gherkin
Given the user has starred "Sweep the yard", the last of three Jobs in the list
When the user chooses "Starred First" from the Sort menu
Then "Sweep the yard" is the first, and the others keep their order
And it is still so when the user opens the list again
```

#### Scenario: The top is each person's own

```gherkin
Given Asha has starred "Sweep the yard" and has chosen "Starred First"
When Ravi opens the same list
Then Ravi's list has its ordinary order, and no star
```

#### Scenario: Starred first within a sort

```gherkin
Given the user has starred "Sweep the yard" and "Fix the gate", and has chosen "Starred First"
When the user sorts the Jobs by "Title"
Then the order is "Fix the gate", "Sweep the yard", "Paint the fence"
```
