## MODIFIED Requirements

### Requirement: The ticket page shows its rules
A ticket with rules SHALL show them on its page: open rules first, then by severity, each with its title,
Table and how many rows are left of how many matched when it was added, or all clear. Each counted rule SHALL
link to its Table's list showing exactly the matching rows. The rules SHALL be shown as a list, a table or
tiles, chosen on the page and remembered for the person on every device. While any rule has rows left, the next step SHALL
say how many rules still have rows to fix, without stopping the step.

#### Scenario: Bala sees the open rule first

```gherkin
Given a ticket with the rules "Buyer is blank" (Medium, 3 of 3 rows left) and "Store is blank" (High, all clear)
When Bala opens the ticket
Then the Rules card lists "Buyer is blank" before "Store is blank"
And it reads "3 rows still to fix"
```

#### Scenario: A rule links to its matching rows

```gherkin
Given a ticket with the rule "Buyer is blank" and 3 of 3 rows left
When Bala opens the ticket
Then "Open these rows" points to the "Buyer Assignment" list filtered to role "Buyer" and person blank
```

#### Scenario: Bala adds a rule from the ticket page

```gherkin
Given Anjali raised a Data Quality Issue for SAP, assigned to Bala
And the linked Table "Buyer Assignment" has 3 buyer rows whose person is blank
When Bala picks "Buyer Assignment", role is "Buyer" and person is blank on the ticket page
Then the page says it matches 3 rows
And when Bala saves it as "Buyer is blank", the Rules card shows it
```

#### Scenario: The rules can be shown as a table or tiles

```gherkin
Given a ticket with the rule "Buyer is blank" and 3 of 3 rows left
When Bala switches the Rules card to "Tiles"
Then the rule is shown as a tile
And the ticket page opens with tiles for Bala on another device
```

#### Scenario: The next step warns while rules have rows to fix

```gherkin
Given a ticket with the rule "Buyer is blank" and 3 of 3 rows left
When Bala opens the ticket
Then the next step says "1 rule still has rows to fix"
```
