## Why

A person from outside can only be marked Consultant or Vendor. Someone from a sister company in the same group is neither, and nothing says what they do or where (#1812). The owner saw "name · Managing Director at a company · Group Company" and answered "good" (24-Dec-2026).

## What Changes

- **External label** offers a third choice, **Group Company**, beside Consultant and Vendor.
- A Person has two optional fields, **Position** and **Company**, asked for and hidden exactly as the External label is.
- Someone outside reads **name · position at company · label**, each part where it is known: "Kavya Iyer · Consultant". With none of them, "Nila Das · External".
- The three can be filled while adding the person, instead of only after the first save.
- **Unchanged**: none of the three gives access. Who may read them is who may read the label. People already labelled keep their label. Someone who becomes staff reads as staff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `person-line`: what someone from outside reads as.

## Impact

- A migration widens the check on the label and adds two columns to Person.
- The shared line, the server's Person Label, the Person page and its form.
