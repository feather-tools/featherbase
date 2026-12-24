# Comments and History

## ADDED Requirements

### Requirement: Keep words that were not sent

What the user is writing on a record SHALL still be there when they come back to that record in the same browser tab, on whichever page shows its comments. That holds for a new comment and for a reply, answer or edit under one, with its kind and the person it is for. It is gone once sent, cancelled or cleared, and never appears on another record.

#### Scenario: A question waits on its record

```gherkin
Given Asha is writing the question "Which supplier?" for Ravi on the order "Racks", and has not sent it
When she opens the store "Lakeside"
Then she has nothing written there
When she goes back to "Racks"
Then the question "Which supplier?" for Ravi is there to send
```

#### Scenario: Started in an app, finished in the Admin

```gherkin
Given Asha is writing the reply "By two days" to Ravi's comment on the order "Racks" on an app's page
When she opens "Racks" in the Admin
Then the reply "By two days" is there to send
```

#### Scenario: Sent words are gone

```gherkin
Given Asha wrote "Which supplier?" on the order "Racks", left, and came back to it
When she sends it, leaves again and comes back
Then she has nothing written on "Racks"
```

### Requirement: Words that were not sent are only their writer's

Words not sent yet SHALL be shown only to the person who wrote them, until they sign out. While the user views or acts as someone else, their own words are not shown, and what they write as that person is kept apart.

#### Scenario: Ravi signs in after Asha

```gherkin
Given Asha is writing "Ask for a discount" on the order "Racks", and has not sent it
When she signs out and Ravi signs in, in the same tab
Then Ravi has nothing written on "Racks"
When Ravi signs out and Asha signs in again
Then Asha has nothing written on "Racks"
```

#### Scenario: Priya acts as Meena

```gherkin
Given Priya, who may act as Meena, is writing "Count it again" on a row both can open
When she acts as Meena
Then nothing is written on the row
When she stops acting as Meena
Then "Count it again" is there to send
```

### Requirement: An edit never replaces newer words unnoticed

If a comment's words were changed after the user began editing it, the user SHALL be told so, with the newer words in view, before they save theirs.

#### Scenario: Someone changed the comment meanwhile

```gherkin
Given Asha is changing her comment "Ten racks" on the order "Racks" to "Twelve racks", and has not saved it
And a System Manager changed the comment to "Eleven racks" while she was on another record
When she goes back to "Racks"
Then she sees "Eleven racks", her own "Twelve racks" still to save, and that the comment was changed
```
