## ADDED Requirements

### Requirement: Each change to an account is kept, to be explained

Featherbase SHALL keep a change for each account the sync finds added, switched off, removed or back, with the day it was found. The first list Featherbase ever reads SHALL make none. The MotherDuck reviewer SHALL be told once a run, however many accounts changed.

#### Scenario: One account goes and another comes

```gherkin
Given MotherDuck listed "asha_reports" and "ravi_md" yesterday, and the sync has read them
When MotherDuck no longer lists "ravi_md", lists "nila_new" as well, and the sync runs twice
Then "ravi_md" has the change Removed and "nila_new" the change Added, once each, with the day and no reason
And the reviewer has one notice, that 2 accounts changed
```

#### Scenario: An account is switched off and comes back

```gherkin
Given MotherDuck lists "ravi_md"
When MotherDuck switches it off, and later on again, and the sync runs after each
Then "ravi_md" has two changes, Switched Off and then Back
```

### Requirement: A System Manager says who asked for a change and why

On the Link MotherDuck Accounts screen a System Manager SHALL see the changes nobody has explained, and give each a reason, who asked, a line of detail and, where their own team made the change, a ticket. A ticket SHALL be asked for and never required. The reason Other SHALL need a line of detail. What was said SHALL be kept with the account.

#### Scenario: A shared login is removed

```gherkin
Given the account "store_shared" was found Removed, and nobody has said why
When a System Manager opens Needs a reason, chooses "Shared Login", says that Bala Kumar asked and that their team did it, and gives no ticket
Then it is saved, says that there is no ticket yet, and no change is left to explain
And the record of "store_shared" lists the change
```
