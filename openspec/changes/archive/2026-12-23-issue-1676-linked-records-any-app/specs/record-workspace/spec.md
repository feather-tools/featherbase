# Record Workspace

## ADDED Requirements

### Requirement: See a record's linked records on any app's page

An app's page SHALL be able to show a record's linked records as the Admin does: the records it points to, and the records that point to it, grouped by what they are, by name and counted. The app SHALL declare nothing for it.

#### Scenario: A person's visits on an app's page and in the Admin

```gherkin
Given an app whose page shows a person's linked records
And Priya leads the visits "Check the gate" and "Mend the fence"
When the user opens Priya on the app's page
Then the linked records show two visits, "Check the gate" and "Mend the fence"
And Priya's page in the Admin shows the same two visits
```

#### Scenario: A long group opens in place

```gherkin
Given twelve visits to Bayside
When the user opens Bayside on the app's page
Then ten of the twelve visits show
When the user asks for all twelve
Then all twelve visits show on the same page
```

### Requirement: Linked records tell each person only of what they may read

Linked records SHALL be named and counted for the person reading them. A record they may not read SHALL be neither named nor counted. A kind of record they may not read, or a link they may not see, SHALL not be mentioned at all.

#### Scenario: Two people see their own visits to one site

```gherkin
Given Meena may read the visits "Check the gate" and "Mend the fence" to Bayside
And Ravi may read only "Mend the fence"
When Meena opens Bayside on the app's page
Then she sees two visits, "Check the gate" and "Mend the fence"
When Ravi opens Bayside on the app's page
Then he sees one visit, "Mend the fence"
```

#### Scenario: Someone who may read none of the visits

```gherkin
Given two visits to Bayside
And Kiran may read visits, but neither of these two
When Kiran opens Bayside on the app's page
Then visits are among the kinds with none
And nothing tells Kiran that Bayside has visits
```

#### Scenario: A link the reader may not see

```gherkin
Given a visit and a delivery to Bayside
And Asha may read visits, but not which site a visit is to
When Asha opens Bayside on the app's page
Then she sees the delivery
And visits are not mentioned
```
