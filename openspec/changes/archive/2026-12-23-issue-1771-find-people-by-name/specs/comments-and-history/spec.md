# Comments and History

## MODIFIED Requirements

### Requirement: Mention someone in a comment

Writing @ followed by a person's username in a comment, or @ followed by
their full name in square brackets, SHALL name that person, if they exist;
whether they are told is in Notifications, Email and Webhooks. A full name shared by two people
notifies neither, unless their email address follows the name: choosing one of them from the list
writes it so. An email address alone is never a mention.

#### Scenario: A mention only counts for a real person

- **WHEN** the user writes "@ghost" in a comment and no user by that name
  exists
- **THEN** no notification goes out for that mention

#### Scenario: Two people share a name

- **WHEN** the user writes a full name in brackets and two people have that
  name
- **THEN** neither is notified

#### Scenario: Choose one of two people with the same name

```gherkin
Given two people called "Dev Pillai"
And Asha, who may not read people's records, writing a comment on the order "Racks"
When she chooses one of them from the people offered after an @
Then that person is notified and the other is not
And the comment reads "@Dev Pillai"
```

#### Scenario: An email address in the text

- **WHEN** the user writes "ask me at ravi@gmail.com" in a comment
- **THEN** no one is notified

### Requirement: Read a change in words

A change to a record SHALL read in words between its comments, with who made it and when. A person it names SHALL be named to everyone who reads it, and lead to their record only for someone who may open it.

#### Scenario: A change that names a person

```gherkin
Given the order "Racks" changed from Ravi to Dev
When Asha, who may not open people's records, reads its history
Then the change names Ravi and Dev, and neither name is a link
And for a System Manager both names are links
```
