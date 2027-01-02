## REMOVED Requirements

### Requirement: Discover available components

**Reason**: The component gallery is removed with the UI Lab (#2034). A part is
looked up in Storybook, where every kit component has its stories, searchable
by name, with its source beside it.

**Migration**: None. Every example the gallery drew is a story of the same
component in `packages/ui-kit/src`.

### Requirement: Work in the available content area

**Reason**: The UI Lab's prototype collections are removed (#2034). A prototype
is now a page in a real local Featherbase, inside the real shell, so it has the
content area, the search and the way back that every real page has.

**Migration**: None. Nothing outside the UI Lab used its collections.

### Requirement: Explore safely with synthetic examples

**Reason**: The UI Lab's pretend server is removed (#2034). A prototype runs on
a real local Featherbase with its own scratch database and made-up data, so
there is no pretend server to label and no real account it could reach. The
switch between populated, empty, loading, failed and no access is kept, as a
requirement of the live-site prototypes in this change.

**Migration**: None. The states switch is the one idea carried over; see the
requirement added by this change.

### Requirement: Retain the screen for integration

**Reason**: The UI Lab is removed (#2034). A prototype of a platform screen is
already a file of the web app drawn in the Admin's frame, and a prototype of an
app's screen is that app's own screen, so there is no second copy to keep in
step when real data arrives.

**Migration**: None.
