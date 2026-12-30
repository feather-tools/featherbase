## ADDED Requirements

### Requirement: Someone new says who they are

Someone who says that they are not on the staff SHALL be asked, before a person is made, whether they are a consultant, a vendor or a new joiner, and what they do; and MAY give their company, the store or office they work with, and up to five people here who should know. Those SHALL be told once. The answer SHALL give no access. It SHALL be shown to whoever decides on their access, and once they are given any, a consultant's or vendor's SHALL stand on their Person, unless something does already.

#### Scenario: A consultant asks for an account

```gherkin
Given Divya, a consultant, signs in with Google as "divya@example.com", which nobody here has
When she says that she is a consultant, a data engineer at "Outside Example", and picks Ravi Nair as someone who should know
Then Ravi is told that she asked for an account
And whoever decides on her access reads what she said, and that Ravi knows
But her Person says nothing of it until she is given access
```

#### Scenario: An answer that leaves out what they do

```gherkin
Given a visitor signs in with Google as "visitor@example.com", which nobody here has
When they say only that they are a vendor
Then they are asked what they do, and nobody is made
```

### Requirement: Someone new can find who to name

While their sign-in waits, and only in that browser, someone new SHALL be able to find people here by the first three letters or more of a name, and companies already written on somebody from outside by two. A person found SHALL be told by name, job and place alone, never by email, phone or code, and SHALL not be found by them. Nobody who has left or is from outside SHALL be found.

#### Scenario: Looking for a colleague

```gherkin
Given Ravi Nair is the store manager at Lakeside, Ravindra has left, and a consultant works for "Outside Example"
When a visitor whose sign-in waits looks for "rav", for "ra", and for Ravi's email, and for the company "out"
Then only "rav" finds anybody: Ravi Nair, Store Manager at Lakeside, and nothing more of him
And the company found is "Outside Example"
And another browser finds nothing
```

### Requirement: Staff can correct what is known of them

Someone SHALL be able to read what is known of them: their name, code, job, place and email, where there is any. Where the Tickets app is on they SHALL be able to correct their name, job and place. A correction SHALL change nothing by itself: it SHALL raise a ticket in their name with the old and the new of each, of the type `staff_details` where the instance has one.

#### Scenario: Arun has moved to another store

```gherkin
Given Arun Prakash, whom the staff service has as Store Manager at Lakeside
When he corrects his place to "Hill Road"
Then a ticket in his name says that his place is Lakeside now and should be Hill Road
And what is known of him is as it was
But a correction of his code is refused, and so is one that changes nothing
```
