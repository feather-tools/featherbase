## ADDED Requirements

### Requirement: A System Manager acts as others without an app
A System Manager SHALL be able to act as any other person on any instance, whether or not an app offers acting. When no app describes people, they are found by name or email and shown with their email. A person who is not a System Manager and holds no app's grant SHALL be offered neither acting nor viewing.

#### Scenario: A System Manager is offered acting with no app

```gherkin
Given no app offers acting, and Sam is a System Manager
When Sam opens the bar
Then he is offered to act as someone
```

#### Scenario: A System Manager finds a person by email and acts as them

```gherkin
Given no app offers acting, and Sam is a System Manager
When Sam looks for "meena.leader@" and acts as Meena, and changes one of her rows
Then Meena is found with her email, and the row reads as changed by Meena, by Sam acting as her
```

#### Scenario: Someone who is not a System Manager is offered nothing

```gherkin
Given no app offers acting, and Meena is not a System Manager
When Meena opens the bar
Then she is offered neither acting nor viewing
```
