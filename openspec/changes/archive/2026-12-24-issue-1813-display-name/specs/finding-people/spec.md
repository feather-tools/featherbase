## ADDED Requirements

### Requirement: Found by either name

A person with a Display Name SHALL be found by it and by their Full Name, wherever people are searched for, by whoever can find them at all.

#### Scenario: Looking for the short name

```gherkin
Given Ashalatha Menon, whose Display Name is "Tuli"
And Meena, who may not read people's records
When Meena looks for "tuli" to choose a person, and "menon"
Then both find "Tuli (Ashalatha Menon)"
When a System Manager looks for "tuli" in search, in the list of people, in View as, to mention someone and among MotherDuck suggestions for "tuli"
Then each finds "Tuli (Ashalatha Menon)"
```
