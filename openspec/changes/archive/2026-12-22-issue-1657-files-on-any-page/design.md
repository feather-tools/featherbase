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

### A file opens by its own address, not from a copy the page fetched

The list links to the file's address. The browser sends the page's sign-in cookie with it, and the server's headers decide that a picture or PDF shows and that a web page or an SVG is saved.

*Rejected: fetching the file and opening it from the page's memory.* Such a copy carries none of the server's headers, so an uploaded web page or SVG would run as the app unless the page repeated the server's list of safe kinds. It would also lose the file's name and an address people can share.
