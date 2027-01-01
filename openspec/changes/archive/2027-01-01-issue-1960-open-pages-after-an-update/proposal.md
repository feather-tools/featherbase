## Why

Sites are about to update every night, and a page left open over an update misbehaves (#1960). It says "You can't see this record" of a record the person may see, refuses a save in a developer's words with no way on, and the Apps page crashed with "Minified React error #130".

The crash was an old page given newer data: an app's new version named an icon the open page had never heard of, and the app switcher drew nothing in its place, which ends the page. The page had not loaded any part of the new version; the server already refuses it those.

## What Changes

- An open page finds out that the site was updated, says so once at its top, and offers one button that loads it again. It asks before typed words would be lost.
- A page loads itself again in two cases only: when a person moves to another page of the Admin, and when they come back to a tab that was hidden for half an hour and on which they had touched nothing.
- While the site switches over, what a page reads is held and read again, and an app opened then opens by itself once it is ready. Nothing says a person may not see a record because of an update.
- A page that stops working says so in plain words, with the same button, and the site's own log gets what failed, without the page's data.
- An icon a page doesn't know is drawn as a plain one.

An older page still has the old code, so all of this helps from the next update on. What the server answers reaches pages already open: the words of a refused save.

## Capabilities

### New Capabilities

### Modified Capabilities

- `running-an-instance`: what an open page does while the site is updated and afterwards, and what it does when it stops working.

## Impact

- The Admin and every app's page, through the platform's bar; the apps themselves don't change.
- The server answers two more cases by name: this page is from before an update, and the site is switching over.
