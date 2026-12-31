# Tickets raiser

## RENAMED Requirements

- FROM: `### Requirement: A System Manager raises a ticket on someone's behalf`
- TO: `### Requirement: Anyone raises a ticket for somebody else`

## REMOVED Requirements

### Requirement: A System Manager corrects who raised a ticket
**Reason**: anyone who reads the details may (#1961).
**Migration**: "The raiser can be corrected".

### Requirement: Only a System Manager changes the raiser
**Reason**: anyone who reads the details may (#1961).
**Migration**: "Whoever reads a ticket's details may change its raiser".

### Requirement: Only a System Manager names someone else as raiser
**Reason**: anyone who may raise a ticket may (#1961).
**Migration**: "A named raiser is an enabled person".

## MODIFIED Requirements

### Requirement: The raiser can be corrected
A ticket's raiser SHALL be changeable to a different person, with a reason. The new raiser SHALL then hold everything a raiser holds, and the old raiser SHALL lose it, on a private ticket too. Whoever typed the ticket in SHALL keep reading it, whoever its raiser is. Nothing else about the ticket SHALL change.

#### Scenario: The new raiser reads a private ticket, and so does whoever typed it in

```gherkin
Given the Data Quality Issue type is private
And Anjali raised a Data Quality Issue for SAP, assigned to Bala
When Bala changes the raiser to Colleague because "Anjali only keyed it in"
Then Colleague reads the ticket's details, and Anjali, who typed it in, still does
And the ticket is still assigned to Bala and in "Raised"
```

#### Scenario: A replaced raiser who did not type it in stops reading it

```gherkin
Given the Data Quality Issue type is private
And Support raised a Data Quality Issue for SAP on Anjali's behalf, assigned to Bala
When Bala changes the raiser to Colleague because "Colleague asked, not Anjali"
Then Colleague reads the ticket's details, and Anjali no longer does
```

#### Scenario: The raiser's step moves to the new raiser

```gherkin
Given Anjali raised a Data Quality Issue for SAP, assigned to Bala
When Bala asks "Which plant?" and the ticket waits for its raiser
And Anjali changes the raiser to Colleague because "Anjali only keyed it in"
Then Colleague may answer it, and Anjali may not
```

### Requirement: The change of raiser reads by name in the ticket's history
A change of raiser SHALL be one event in the ticket's history. It SHALL name the old raiser, the new raiser and who changed it, say when, and give the reason. On a private ticket it SHALL be read by the raiser, the assignee, whoever typed the ticket in, and support.

#### Scenario: Support reads who changed the raiser and why

```gherkin
Given Anjali raised a Data Quality Issue for SAP, assigned to Bala
When a System Manager changes the raiser to Colleague because "Anjali only keyed it in"
And support opens the ticket's activity
Then the history names Anjali, Colleague and the System Manager, and gives the reason
```

### Requirement: Anyone raises a ticket for somebody else
Anyone who may raise a ticket, an automation included, SHALL be able to name somebody else as its raiser. That person SHALL hold everything a raiser holds from the start, on a private ticket too, and whoever typed it in SHALL keep reading it. The ticket's history SHALL say who raised it for whom.

#### Scenario: A colleague types in a private ticket for Anjali

```gherkin
Given the Data Quality Issue type is private
When Colleague raises a Data Quality Issue for SAP on Anjali's behalf
Then Anjali is the raiser, finds it in her own list and reads the ticket's details
And Colleague still reads the ticket's details
And both read in its history that Colleague raised it for Anjali
```

#### Scenario: An agent raises a private ticket for Anjali

```gherkin
Given the Data Quality Issue type is private
When an agent holding System Manager raises a Data Quality Issue for SAP on Anjali's behalf
Then Anjali is the raiser and reads the ticket's details
And the history says the agent raised it on Anjali's behalf
```

#### Scenario: The raiser's step belongs to the named raiser

```gherkin
Given an agent holding System Manager raised a Data Quality Issue for SAP on Anjali's behalf, assigned to Bala
When Bala asks "Which plant?" and the ticket waits for its raiser
Then Anjali may answer it, and the agent may not
```

## ADDED Requirements

### Requirement: The raiser can be corrected`
- FROM: `### Requirement: Only a System Manager changes the raiser`
- TO: `### Requirement: Whoever reads a ticket's details may change its raiser`
- FROM: `### Requirement: A System Manager raises a ticket on someone's behalf`
- TO: `### Requirement: Anyone raises a ticket for somebody else`
- FROM: `### Requirement: Only a System Manager names someone else as raiser`
- TO: `### Requirement: A named raiser is an enabled person`

### Requirement: Whoever reads a ticket's details may change its raiser
The server SHALL refuse a change of raiser from anyone who cannot read the ticket's details, such as someone who sees only a private ticket's title. It SHALL refuse any other write of the raiser, except when the ticket is raised.

#### Scenario: Anyone corrects a ticket whose details everyone reads

```gherkin
Given Anjali raised a Data Quality Issue for SAP, assigned to Bala
When Colleague changes the raiser to Colleague because "Anjali only keyed it in"
Then Colleague is the raiser
```

#### Scenario: Someone who sees only the title is refused

```gherkin
Given the Data Quality Issue type is private
And Anjali raised a Data Quality Issue for SAP, assigned to Bala
When Colleague changes the raiser to Colleague because "Anjali only keyed it in"
Then the change of raiser is refused and Anjali is still the raiser
And Colleague still cannot read the ticket's details
```

#### Scenario: A direct save is refused

```gherkin
Given Anjali raised a Data Quality Issue for SAP, assigned to Bala
When a System Manager saves the ticket directly with Colleague as its raiser
Then the change of raiser is refused and Anjali is still the raiser
```

### Requirement: A named raiser is an enabled person
The server SHALL refuse a new ticket whose named raiser is not an enabled person: somebody who has left, or an automation. A refused ticket SHALL not be created.

#### Scenario: A person who has left cannot be named

```gherkin
Given Colleague has been disabled
When an agent holding System Manager raises a Data Quality Issue for SAP on Colleague's behalf
Then the ticket is refused and none is created
```

### Requirement: An email address names the raiser
Wherever a raiser is named, an email address SHALL do. An address somebody has, in any capitals, SHALL name that person. An address nobody has SHALL add a person with that address, a name if one is given, and no roles. If the ticket is not saved, nobody SHALL be added.

#### Scenario: Somebody who is not in Featherbase yet

```gherkin
Given nobody has the address "meena@example.test"
When Colleague raises a Data Quality Issue for SAP for "meena@example.test", named "Meena"
Then one person was added with that address and the name Meena, and holds no roles
And Meena is the ticket's raiser
```

#### Scenario: A known address in other capitals

```gherkin
Given Anjali's address is "anjali@people.example.test"
When Colleague raises a Data Quality Issue for SAP for "Anjali@People.Example.Test", named "Someone Else"
Then Anjali is the ticket's raiser, under her own name, and nobody was added
```

#### Scenario: The address of somebody who has left

```gherkin
Given Anjali's address is "anjali@people.example.test"
And Anjali has been disabled
When Colleague raises a Data Quality Issue for SAP for "anjali@people.example.test"
Then the ticket is refused, none is created and nobody was added
```

### Requirement: Who added a person is on their record
A person added with a ticket SHALL show in their own history who added them and for which ticket, and the ticket's history SHALL say that they were added.

#### Scenario: An administrator looks at somebody added

```gherkin
Given Colleague raised a Data Quality Issue for SAP for "meena@example.test", named "Meena"
When an administrator opens Meena's history
Then it says that Colleague added her, and names the ticket
```
