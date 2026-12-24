## MODIFIED Requirements

### Requirement: Read a change in words

A change to a record SHALL read in words between its comments, with who made it and when. A person it names SHALL be named to everyone who reads it, and lead to their record only for someone who may open it. A long value SHALL show its first two lines, and the rest when asked for; an old and a new value fold apart.

#### Scenario: A change that names a person

```gherkin
Given the order "Racks" changed from Ravi to Dev
When Asha, who may not open people's records, reads its history
Then the change names Ravi and Dev, and neither name is a link
And for a System Manager both names are links
```

#### Scenario: A change to a long description

```gherkin
Given a store's short description changed to one of six lines, and then its city from "Kochi" to "Kollam"
When the user reads its history
Then the long description is folded to two lines and offers to show more
And showing more opens all of it, and it can be folded again
And the change of city reads in one sentence, with nothing to open
```
