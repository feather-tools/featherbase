## 1. Tests first

- [x] 1.1 Scenarios on the server: a reader sees and opens a record's files; someone who can't open the record can do neither
- [x] 1.2 Scenarios in the web suite: the same files on a package's page and in the Admin; a file added there is private
- [x] 1.3 The component on its own: what is offered, a refused add, a refused remove, a failed read

## 2. Server

- [x] 2.1 The route that lists a record's files, in a file of its own, with whether each may be removed
- [x] 2.2 A row's `upload` capability follows the upload route's rule
- [x] 2.3 A private file opens on an app's own address

## 3. UI kit and Admin

- [x] 3.1 The list of files moves to the UI kit; the Admin's file wraps it

- [x] 3.2 After review: a file in a column the reader can't see is left out; Attach is not offered while acting as someone or through a view; one removal at a time; long names fit

## 4. Verify

- [x] 4.1 Typechecks, touched tests, scenario and spec checks
- [x] 4.2 Independent headless check of the issue's checklist, and a review of who can read files
