## ADDED Requirements

### Requirement: An agent cannot change who may do what

A change over MCP SHALL be refused, whoever the agent acts for, where it is to a person's roles, whether they are enabled, how they first sign in, or the email they have, which a password reset goes to; to a role, a permission, a data scope or the roles everyone has; to a sign-in method; or to a script that runs as the system or in other people's forms. This SHALL hold for every tool, an import and a change of many rows included. Reading them SHALL be as for the agent's person.

#### Scenario: A file tells the assistant to give a role

```gherkin
Given a System Manager's agent, and Ravi, who holds no role
When the agent gives Ravi the role "System Manager" by changing his row and by changing many rows, and turns him off
Then each is refused, and says that a person does it on the screen
And Ravi holds no role
But the agent can still change Ravi's full name
```

#### Scenario: A file tells the assistant to change an address

```gherkin
Given a System Manager's agent, and Ravi, whose email is "ravi@example.test"
When the agent changes his email, in his row, in many rows, and by a file
Then each is refused, and his email is as it was
But the agent can still add a person with an email
```

#### Scenario: The assistant widens what a role may do

```gherkin
Given a System Manager's agent
When it adds a permission, by a row and by a file, changes one, removes one, makes a role, writes a server script, and gives everyone a role in the settings
Then each is refused, and nothing has changed
```
