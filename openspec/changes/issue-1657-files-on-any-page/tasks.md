## 1. Tests first

- [ ] 1.1 Scenarios on the server: a reader sees and opens a record's files; someone who can't open the record can do neither
- [ ] 1.2 Scenarios in the web suite: the same files on a package's page and in the Admin; a file added there is private
- [ ] 1.3 The component on its own: what is offered, a refused add, a refused remove, a failed read

## 2. Server

- [ ] 2.1 The route that lists a record's files, in a file of its own, with whether each may be removed
- [ ] 2.2 A row's `upload` capability follows the upload route's rule
- [ ] 2.3 A private file opens on an app's own address

## 3. UI kit and Admin

- [ ] 3.1 The list of files moves to the UI kit; the Admin's file wraps it

## 4. Verify

- [ ] 4.1 Typechecks, touched tests, scenario and spec checks
- [ ] 4.2 Independent headless check of the issue's checklist, and a review of who can read files
