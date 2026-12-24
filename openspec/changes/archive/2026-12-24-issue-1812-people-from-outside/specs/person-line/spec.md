## MODIFIED Requirements

### Requirement: Someone from outside reads as what they are

Someone who is not staff SHALL read their position at their company, then their External Label (Consultant, Vendor or Group Company), each where it is known, to a viewer who may read their record, whether or not an app that describes people answers. With none of the three they SHALL read External once such an app says they are not staff, and never before. None of the three gives any access. A built-in account is never called external.

#### Scenario: A consultant and a vendor

```gherkin
Given Kavya Iyer, a Consultant, Omar Shaikh, a Vendor, and Nila Das, none of them on the staff list
When a System Manager looks for each of them
Then they read "Kavya Iyer · Consultant", "Omar Shaikh · Vendor" and "Nila Das · External"
When the app that describes people cannot answer
Then they read "Kavya Iyer · Consultant", "Omar Shaikh · Vendor" and "Nila Das · nila@example.test"
```

#### Scenario: Someone from a company in the same group

```gherkin
Given Farah Sheikh, not on the staff list, Managing Director at Lakeside Fashions and labelled Group Company
When a System Manager looks for "farah"
Then she reads "Farah Sheikh · Managing Director at Lakeside Fashions · Group Company"
And she may do nothing she could not do before
When the app that describes people cannot answer, and her label is taken off
Then she reads "Farah Sheikh · Managing Director at Lakeside Fashions"
When someone who may not read people's records looks for "farah"
Then she reads "Farah Sheikh · farah@example.test"
When Farah joins the staff as a Buyer at Lakeside, code KL-RR-0012
Then she reads "Farah Sheikh · KL-RR-0012 · Buyer at Lakeside"
```

## ADDED Requirements

### Requirement: What someone outside does is asked for on their record

A Person SHALL offer External label, Position and Company, all optional, while the person is new or External, and SHALL NOT offer them for someone on the staff.

#### Scenario: Add someone from outside in one go

```gherkin
Given a System Manager adding a person
When they fill in "Farah Sheikh", Group Company, Managing Director and Lakeside Fashions, and save once
Then the record keeps all three
And her page still offers them
```
