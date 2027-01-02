# Tickets data quality rules

## REMOVED Requirements

### Requirement: The ticket page shows its rules

**Reason**: Its warning stood on every step. It is said where it matters, on the step that finishes the ticket. The rest stays, in the requirement below.
**Migration**: None.

## ADDED Requirements

### Requirement: A ticket's rules are shown on its page
A ticket with rules SHALL show them on its page: open rules first, then by severity, each with its title,
Table and how many rows are left of how many matched when it was added, or all clear. Each counted rule SHALL
link to its Table's list showing exactly the matching rows.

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

### Requirement: Rules are laid out as the person likes
The rules on a ticket SHALL be shown as a list, a table or tiles, chosen on the page and kept for the person.

#### Scenario: The rules can be shown as a table or tiles

```gherkin
Given a ticket with the rule "Buyer is blank" and 3 of 3 rows left
When Bala switches the Rules card to "Tiles"
Then the rule is shown as a tile
And the ticket page opens with tiles for Bala on another device
```

### Requirement: Finishing a ticket warns of rules with rows to fix
A step that finishes the ticket SHALL first say how many rows its rules still have to fix, as far as the person may read them, without stopping the step.

#### Scenario: Finishing a ticket says that its rules have rows to fix

```gherkin
Given a ticket with the rule "Buyer is blank" and 3 of 3 rows left
And Bala has marked it fixed
When someone who may read those rows is about to verify and close it
Then they read that its rules still have 3 rows to fix, and may close it all the same
```

#### Scenario: Finishing a picked ticket says the same

```gherkin
Given a ticket with the rule "Buyer is blank" and 3 of 3 rows left
When Bala picks it in the list and is about to resolve it
Then they read that its rules still have 3 rows to fix
```

## MODIFIED Requirements

### Requirement: The ticket page lists the rows it covers
A ticket that the instance's Data Quality Row Table names SHALL list those rows on its page to everyone
who can see the ticket, under a count of how many there are and how many are fixed. Each row SHALL show its
Table, the row, what is wrong, and whether it is fixed (with the day) or open; open rows come first. A row and its
status SHALL link to the affected record and to its Data Quality Row record, each only for a viewer who may
read it; for anyone else they SHALL be plain text.

#### Scenario: Everyone who can see the ticket sees the rows it covers

```gherkin
Given Anjali's Data Quality Issue covers 3 rows, one fixed on 07-Nov-2026
When Anjali, Bala or Colleague opens the ticket
Then each sees the same 3 rows, the open ones first
And the list reads "3, 1 fixed"
```

#### Scenario: A row links to its record only for someone who may read it

```gherkin
Given Anjali's Data Quality Issue covers the Section "North Grocery", which only Tickets support may read
When Bala opens the ticket
Then "North Grocery" links to its Section record
And when Anjali opens the ticket, "North Grocery" is plain text
```

### Requirement: The ticket page leads with the ticket's own words and links its people
The ticket page SHALL show the ticket's original message first, before the rows it covers, its rules and its
public progress. The person who raised the ticket and the person it is assigned to SHALL be shown by name and
link to their Person record for a viewer who may read it.

#### Scenario: Support reads the message before the rows

- **WHEN** someone who may read a data quality ticket's message opens it
- **THEN** its original message is the first thing under the ticket's heading, and the raiser's name links to their record only if they may read Person
