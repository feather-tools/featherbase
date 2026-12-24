# act-as Specification

## ADDED Requirements

### Requirement: Acting leaves a person's own questions alone

While acting, nobody SHALL answer, pass on or close a question in the person's name.

#### Scenario: Priya acts as Meena

```gherkin
Given Meena is asked "Is it counted?" on her own row
When Priya, acting as Meena, looks at the row and tries to answer the question
Then the answer is refused, and the question stays open
```

## REMOVED Requirements

### Requirement: Acting leaves a person's own questions and notes alone

**Reason**: Nobody keeps a note to themselves any more (#1796). What it said of questions is above.
**Migration**: None needed.
