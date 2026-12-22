## MODIFIED Requirements

### Requirement: Values print as text

A value in a row SHALL print as the Admin shows it, in the plain layout, a sub-table, a print format or a letterhead; an instant prints on India's clock. A template SHALL get the value as stored by naming `raw.` and the column. A value is always text: even when it looks like markup, it never becomes part of the page or the PDF.

#### Scenario: A customer name with markup in it

- **WHEN** a row whose customer name contains a picture tag is printed with a
  print format that shows the customer
- **THEN** the page shows the tag as text, and no picture or script is added

#### Scenario: An amount, a day and a choice

- **WHEN** a bill of 123456.5 rupees due on 2026-12-22 at the stage "shut", labelled "Closed", is printed
- **THEN** the page and its PDF show ₹1,23,456.50, 22-Dec-2026 and Closed

#### Scenario: A template asks for the value as stored

- **WHEN** a print format shows `{{ amount }}` and `{{ raw.amount }}` for that bill
- **THEN** the first reads ₹1,23,456.50 and the second the amount as stored
