## Decisions

### A record's files have a read of their own, which opens the record

The list is read from a route that opens the record as the caller, with every check that applies to opening it, and then returns the files on it. The right to files in general is not asked.

*Rejected: letting everyone read the File Table, narrowed to rows they can open.* It would also open files attached to a whole Table or to nothing, which stay with the right to files, and it would change what every other list, report and link of files shows.

*Rejected: a grant on File for each package's roles.* A package has nothing to declare (#1653), and a forgotten grant would hide files from people who can open the record.

### The list says which files this person may remove

Each file in the answer carries whether the caller may remove it, decided by the check the removal itself runs. The page offers removal only where it is true.

*Rejected: offering removal to whoever may change the record.* Removing a file needs the right to delete files today, and widening that is the owner's to decide.

### A file kept in a column the reader can't see is left out

A record can hold a file in one of its own columns, and a role may be kept from reading that column. The list leaves such a file out for that reader, as the record does.

*Rejected: listing every file on the record.* It would undo a restriction someone set on that column, and nobody asked for that.
