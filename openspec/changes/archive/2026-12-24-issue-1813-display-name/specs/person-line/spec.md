## ADDED Requirements

### Requirement: A person known by another name reads with both

A Person MAY have a Display Name. Wherever the platform names that person, their name SHALL read as the Display Name with the Full Name in brackets after it; with no Display Name, or one that says the same as the Full Name, it SHALL read as the Full Name alone. Bringing people in from staff records SHALL NOT change a Display Name.

#### Scenario: Asha is known by her short name

```gherkin
Given Ashalatha Menon, code KL-RR-0021, a Cashier at Lakeside, whose Display Name is "Asha"
And Dev Pillai, whose Display Name is "dev  pillai"
When a System Manager looks for each of them
Then they read "Asha (Ashalatha Menon) · KL-RR-0021 · Cashier at Lakeside" and "Dev Pillai"
When Asha comments on a record
Then the comment is by "Asha (Ashalatha Menon)"
When her Full Name is saved again as "Ashalatha K Menon"
Then she reads "Asha (Ashalatha K Menon) · KL-RR-0021 · Cashier at Lakeside"
```

### Requirement: Display Name has the rights of Full Name

Whoever may read a person's Full Name SHALL be able to read their Display Name, and whoever may change the one may change the other; nobody else can.

#### Scenario: Full Name is not theirs to change

```gherkin
Given Ashalatha Menon, whose Display Name is "Asha"
And Meena, who may read Full Name and email in Person and change only the username
When Meena opens Ashalatha's record
Then she reads the Display Name "Asha"
When she changes the Display Name
Then she is refused
```
