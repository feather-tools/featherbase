# List View

## MODIFIED Requirements

### Requirement: A column or a role opens in a pane beside the lists

Opening a column or a role on Table Settings SHALL open its pane beside the lists, which narrow to make room (#1623). A column's pane SHALL offer its label, Rename, Make link or Make text and a link's target, the title, In List, Required and Remove Column; on a Table read from an outside database, only the label, In List and the title. A role's pane SHALL offer Read, Change, Add and Delete, and Submit, Cancel and Amend where the rows are submitted or the role holds one.

#### Scenario: A column opens beside the lists

```gherkin
Given a System Manager on the settings of "Task"
When the user opens the column "State"
Then its pane shows the label "State", the type "Choice" and the choices "Open" and "Closed"
When the user changes the label to "Stage" and saves
Then the Columns list names it "Stage"
```
