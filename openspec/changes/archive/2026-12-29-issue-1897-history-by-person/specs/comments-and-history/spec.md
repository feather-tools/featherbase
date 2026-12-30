## ADDED Requirements

### Requirement: Look at one person's entries alone

The user SHALL be able to look at what one person did in a history: what they wrote, changed and attached, and the threads they replied in. The people offered SHALL be those who did something there, the user themselves first, as Me. It SHALL work together with looking at one kind of entry. While anyone's entries are hidden the history SHALL say whose are shown, and it starts with everyone's again the next time it is opened.

#### Scenario: Meena looks at what she did

```gherkin
Given Ravi changed the city of the store "Lakeside", and Meena commented "It jams" on it
When Meena looks at what she did there
Then the history says it shows only what she did, with "It jams" and without the change
When she shows everything again
Then the change is there too
```
