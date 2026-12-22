## 1. The setting and its checks

- [ ] 1.1 Server test: install, validate and the Table engine refuse a missing, circular or required needed column
- [ ] 1.2 Store `needs_column` with the column (migration, schema, meta, an app's `alterColumn`) and check it

## 2. Every save

- [ ] 2.1 Server test: a new value without the needed column is refused; emptying it clears the dependant; an old value is cleared
- [ ] 2.2 One step in the save chain, for new and changed rows

## 3. The form

- [ ] 3.1 Web test: the field is greyed out until the needed field is filled, and emptied with it
- [ ] 3.2 The shared field control and the form follow the setting
- [ ] 3.3 The Admin's column editor shows and sets it
- [ ] 3.4 Headless check in the running app
