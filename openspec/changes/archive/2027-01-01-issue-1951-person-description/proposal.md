## Why

Nothing on a Person says, in plain words, who they are. The owner asked (31-Dec-2026, #1951) for a line such as "Brother of the managing director; based in the Kochi office" on someone who holds no job in the staff records. The External label is a fixed choice for people from outside and does not fit. He also asked that anything else worth noting about a person can be written on their record.

## What Changes

- A Person has an optional **Description**: a line or two about who they are, written by whoever may change the Person, on screen or through an agent.
- It reads under the person's name on their own record.
- **Unchanged**: where a person is chosen or listed they read as before, by name, code, role and place. The Description gives no access and no rule reads it.
- **Unchanged**: comments. A Person's record already takes comments, as every Table's records do (`record-workspace`: "Collaboration is offered on every Table unless switched off"). That is where the other things worth noting go, so no second notes field is added.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `person-line`: a Person may carry a line about who they are.

## Impact

- A migration adds one column to Person.
- The Person page shows the line under the name.
