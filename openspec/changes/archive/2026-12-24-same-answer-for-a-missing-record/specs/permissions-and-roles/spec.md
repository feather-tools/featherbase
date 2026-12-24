## ADDED Requirements

### Requirement: A refusal does not tell whether the record is there

Someone who may not reach a record SHALL get the same answer whether or not it is there, in every way of asking about it. A refusal under a Data Scope, or under the places the org chart gives, SHALL name neither the value that keeps the record away nor the record; only a value the person gave themselves is named back. Someone who may reach every record of the Table SHALL be told that one is not there.

#### Scenario: Asking about a record that is not there, without rights to the Table

- **GIVEN** a table "Night Job" with a record "JOB-1" and none called "JOB-9"
- **AND** a person whose roles grant nothing on "Night Job"
- **WHEN** they open, change, delete or tag "JOB-1", and then "JOB-9"
- **THEN** both are refused in the same words

#### Scenario: A record of another store

- **GIVEN** a person whose Data Scope allows the store "STORE-A" only
- **WHEN** they open a "Night Job" of the store "STORE-B", and then one that is not there
- **THEN** both times they are told that this Night Job is outside what they may work with
- **AND** neither answer names a store

#### Scenario: Someone who may read every record

- **GIVEN** a person who may read every "Night Job"
- **WHEN** they open "JOB-9", which is not there
- **THEN** they are told it was not found
