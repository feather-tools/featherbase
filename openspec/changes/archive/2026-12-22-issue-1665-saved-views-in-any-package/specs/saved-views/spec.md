## ADDED Requirements

### Requirement: A package's list has the Table's saved views

The list a package's page places SHALL show the Table's saved views and let the person open, save, share, star and delete them under the same rules as the Admin's list; a view saved in one place SHALL show in the other. It SHALL offer Reset to the Table's Default, under Views, only where the person's list differs from that default.

#### Scenario: A view saved in the Admin opens on a package's page

```gherkin
Given the items "Apricots" on the shelf "Top" and "Cumin" on the shelf "Bottom"
And the user saved the filter "Shelf = Top" as the view "Top shelf" in the Admin
When the user opens "Top shelf" on the app's page
Then the app's page lists only "Apricots"
```

#### Scenario: A view saved on a package's page opens in the Admin

```gherkin
Given the items "Apricots" on the shelf "Top" and "Cumin" on the shelf "Bottom"
When the user narrows the app's list to the shelf "Bottom" and saves it as the view "Bottom shelf"
Then opening "Bottom shelf" in the Admin's list of Items lists only "Cumin"
And another user who may read the items sees no view "Bottom shelf"
```

#### Scenario: Reset on a package's page brings back the Table's default list

```gherkin
Given the item "Apricots" on the shelf "Top", and the user took the column "Shelf" off their list
When the user chooses Reset to the Table's Default on the app's page
Then the app's list has the column "Shelf" again
And Reset to the Table's Default is no longer offered
```
