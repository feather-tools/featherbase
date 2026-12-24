## 1. Safe saving on a package's page

- [x] 1.1 Scenario: a Task edited on a package's page while someone else changes it
- [x] 1.2 The kit's `useRecordForm`: the record read live, values, saved or not, saving with the stamp, field errors
- [x] 1.3 Someone else's change: told by the record's stamp, shown with a notice that waits for Refresh; Refresh asks first over unsaved edits; a stale save refused, keeping what was typed
- [x] 1.4 The kit's `SaveState` and `ChangedElsewhere`; the Admin's `SaveState` wraps the kit's
- [x] 1.5 Leaving or reloading with unsaved edits asks first

## 2. The Admin's form uses the kit's parts

- [x] 2.1 The notice, Refresh's question and the warning before leaving come from the kit
- [x] 2.2 Its own save, retire, reactivate, submit, cancel and workflow steps show no notice; a change just after its own save does
- [x] 2.3 The form holds its own copy of the record, so another part of the page reading it again changes nothing typed
