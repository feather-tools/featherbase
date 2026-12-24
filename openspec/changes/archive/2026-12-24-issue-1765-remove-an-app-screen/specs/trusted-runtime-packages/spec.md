## MODIFIED Requirements

### Requirement: A removal takes only what the app created

A Table the app took over, and a role another app also uses, SHALL stay. So does every record of another app, even one that pointed at a removed row. Such a Table SHALL stay in the section of the sidebar that the app moved it into, and the preview says which.

#### Scenario: A Table it took over is an ordinary Table again

```gherkin
Given the Places app took over the Table "Site", with three rows made before it
And the Places app is switched off
When the user removes the Places app
Then "Site" still has its three rows
And the user can add a fourth
```

#### Scenario: A renamed app leaves the old one behind

```gherkin
Given an app was renamed, so the old one and the new one are both installed
And both use the role "Asset Reader"
When the user removes the old app
Then the new app's Table and its rows are untouched
And people who hold "Asset Reader" can still read them
```
