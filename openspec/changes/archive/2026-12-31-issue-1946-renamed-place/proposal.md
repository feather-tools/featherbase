## Why

When a record listed in an app's sidebar is renamed, Frequent goes on showing its old name (#1946). The renamed page counts as a new place, and the old one stays until its visits are three months old.

## What Changes

- A renamed page is one place, under its newest name, with the visits of every name it had. This holds in Recently Opened, Frequent and the command bar.
- Places split by an earlier rename come together by themselves. Nothing stored is changed.

## Capabilities

### New Capabilities

### Modified Capabilities

- `app-navigation`: when an app's page is the same recent place.

## Impact

- No app changes anything.
