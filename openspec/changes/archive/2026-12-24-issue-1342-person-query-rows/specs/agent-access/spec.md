## MODIFIED Requirements

### Requirement: Learn what a Table holds

The agent SHALL be able to ask what a Table holds: each column it may read, what kind of value it
takes, whether it is required, the choices it allows and the Table a link points to. Columns the
user may not see SHALL be left out, so the agent never learns they exist. A column that holds a
credential, such as a password hash, SHALL be left out for everyone, an administrator included.

#### Scenario: The agent learns how to fill a Table

```gherkin
Given "Customer" requires a name and offers the choices "Retail" and "Wholesale" for its type
When the agent asks what "Customer" holds
Then it learns that a name is required and that the type is "Retail" or "Wholesale"
```

#### Scenario: A sensitive column stays unknown

```gherkin
Given "Customer" has a sensitive credit limit the user may not see
When the agent asks what "Customer" holds
Then the credit limit is not mentioned
```

#### Scenario: An administrator's agent never hears of a password hash

```gherkin
Given the user is an administrator
When the agent asks what "Person" holds
Then it learns of the full name and the email
And no password hash is mentioned
```

### Requirement: Find rows with conditions

The agent SHALL be able to find rows of a Table by conditions on their columns, in an order it
chooses, a page at a time, and be told how many rows match in all. A page SHALL hold at most 100
rows, so a large Table never floods the agent. An agent that names no columns SHALL get every
column it may read except its nested rows.

#### Scenario: Customers in one city

```gherkin
When the agent asks for customers in Chennai
Then it gets "Acme Traders" and "Bala Stores"
And it is told 2 customers match
```

#### Scenario: A page is capped

```gherkin
Given "Customer" holds 250 customers
When the agent asks for 500 customers at once
Then it gets 100 of them
And it is told 250 match, so it can ask for the next page
```

#### Scenario: People without naming columns

```gherkin
Given a person "Asha Rao" who has a password
When an administrator's agent asks for the people named "Asha Rao" and names no columns
Then it gets "Asha Rao" with her email
And no password hash comes with her
```
