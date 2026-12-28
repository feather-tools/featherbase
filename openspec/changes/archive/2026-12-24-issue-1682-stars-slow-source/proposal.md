## Why

A starred record of an outside data source that is slow to answer held back all of the person's stars (#1682). And when the stars could not be read on an app's page, every star was dead with nothing to say why (#1689).

## What Changes

- Outside sources are read at once, and waited for 2 seconds. The other stars show then; the slow source's own show when it answers.
- A star that could not be read says so, and a press asks again.

## Capabilities

### Modified Capabilities

- `starred-records`: a slow source holds back only its own stars; stars that cannot be read say so.

## Impact

The read of a person's stars, the sidebar, the Starred page, and the star on a record in the Admin and in apps.
