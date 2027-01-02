## ADDED Requirements

### Requirement: A place is said with its code and its town

Where the staff app names the columns of a place's record that hold its short code and its town, the line SHALL read the place as its name, its code in brackets and its town, to everyone signed in. An automation is told them only where its own roles read them. What is empty, or said by the name already, SHALL be left out. In a narrow space the town SHALL go first.

#### Scenario: A store somebody has never heard of

```gherkin
Given Arun Prakash, code KL-RR-0001 on the staff list, who is Staff at Lakeside
And the staff app says which columns hold a store's short code and its town, LKS and Kochi
When someone who may read neither the staff list nor the stores looks for "arun" to choose a person
Then he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside (LKS), Kochi"
And an automation that may not read the stores is told neither
```
