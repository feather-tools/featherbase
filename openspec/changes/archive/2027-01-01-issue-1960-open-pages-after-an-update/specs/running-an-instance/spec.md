# Running an Instance

## ADDED Requirements

### Requirement: An open page says that the site was updated

A page open in the Admin or in an app while the platform, or an app it was working with, moves to another version SHALL say at its top that the site was just updated, with one button that loads the page again. An app added or switched off is no update. What somebody wrote, chose or attached on the page SHALL never be lost by that button without asking first. Where the page can't know whether something would be lost, it SHALL ask.

#### Scenario: The site is updated under an open page

```gherkin
Given a person has a page of an app open
When the site is updated
Then the page says that the site was just updated, and offers to load it again
When they load it again
Then the page is the new version and says nothing of it
```

#### Scenario: Something typed is not saved

```gherkin
Given a person has typed in a page and not saved
And the site is updated
When they choose to load the page again
Then they are asked before anything is lost
When they choose to stay
Then what they typed is still there
```

#### Scenario: An app is added to the site

```gherkin
Given a person has a page open
When an app is added to the site
Then the page says nothing of an update
```

### Requirement: A page from before an update is refused in plain words

What the server refuses because the page is from before an update SHALL be said as that, with what to do about it, and never as something the person may not see or as a change somebody else made.

#### Scenario: A change saved from before the update

```gherkin
Given a person has a record open from before an app was updated
When they save a change to it
Then they read that the site was just updated and that the page must be loaded again
And loading it again is offered where the save was refused
```

#### Scenario: A record opened from before the update

```gherkin
Given a person has an app open from before another app was updated
When they open a record of the updated app
Then they read that the site was just updated, and not that they can't see the record
```

### Requirement: A page loads itself again only where nothing is lost

A page from before an update SHALL load itself again when the person moves to another page of the Admin, or of an app that follows its address, and when they come back to it after half an hour or more away and had touched nothing on it. In every other case it SHALL only offer to. A page on which something was written, chosen or attached and may not be saved SHALL never load itself, nor SHALL one that shows a frame, since it can't know what was done in there.

#### Scenario: Moving to another page of the Admin

```gherkin
Given a person has the Admin open from before an update
When they move to another of its pages
Then that page arrives in the new version
```

#### Scenario: A report being read

```gherkin
Given a person has chosen what a report shows
And the site is updated while they are on another tab for an hour
When they come back
Then the report is as they left it, and the page offers to load again
```

#### Scenario: A page with a frame

```gherkin
Given a page that shows another page in a frame
And the site is updated while the person is on another tab for an hour
When they come back
Then the page is as they left it, and offers to load again
When they choose to load it again
Then they are asked first
```

#### Scenario: A page left alone

```gherkin
Given a person opened a page and touched nothing on it
And the site is updated while they are on another tab for an hour
When they come back
Then the page loads itself again
```

### Requirement: While the site switches over a page waits

From the moment an app's new version is in place until the server that runs it answers, what a page reads of that app SHALL be held and read again by itself, with words that the site will be back in a moment. An app opened meanwhile SHALL say the same and open by itself when it is ready. Everything else on the site SHALL go on working.

#### Scenario: An app is opened while the site switches over

```gherkin
Given an app's new version is in place and the server still runs the one before
When a person opens the app
Then they read that the site is being updated and will be back in a moment
When the server runs the new version
Then the app opens without them doing anything
```

#### Scenario: A record is read while the site switches over

```gherkin
Given an app's new version is in place and the server still runs the one before
When a page reads a record of that app
Then the page says that it will be back in a moment
When the server runs the new version
Then the record is read, without the person asking again
```

### Requirement: A page that stops working says so

A page that can no longer draw itself SHALL say so in plain words and offer to load again, and SHALL show no error of its own code. The site's log SHALL get what failed and where in the code, and none of the record's words, its address included. A page SHALL tell it once, whoever the person is acting as, and what a report holds besides SHALL NOT reach the log.

#### Scenario: A page stops working

```gherkin
Given a person is on a record's page
When the page fails while drawing
Then they read that the page stopped working, and can load it again
And the site's log says what failed, without the record's name
```

#### Scenario: An app's page stops working

```gherkin
Given a person has an app open
When the app's page fails while drawing and goes blank
Then they read that the page stopped working, and can load it again
```

#### Scenario: An app with an icon the page doesn't know

```gherkin
Given a page open from before an icon was added
When an app that uses the new icon is listed in the app switcher
Then the app is listed with a plain icon
```
