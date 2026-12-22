## ADDED Requirements

### Requirement: A package's page learns which field is wrong

When the platform refuses a call from a package's page and names the fields at fault, the refusal the SDK gives the page SHALL carry each field's words and the platform's error type, so the page can show them beside the box as the Admin's form does. A refusal that names no field SHALL carry its message and status as before.

#### Scenario: A refused save names two fields

- **WHEN** a package's page saves an order and the platform refuses it, saying the quantity must be at least 1 and the due day is required
- **THEN** the page's refusal carries both, each under its field's name, with the type ValidationError

#### Scenario: A refusal about no field

- **WHEN** a package's page reads something the person may not read
- **THEN** the refusal carries the platform's words and the type PermissionError, and no fields
