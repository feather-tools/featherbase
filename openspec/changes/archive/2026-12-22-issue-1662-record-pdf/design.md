## Decisions

### The Admin shows the button on its print page, beside Print

The Admin had no PDF download: Print prints the browser's page. Its print page is where a person picks the format and letterhead, so the kit's button sits beside Print there and carries both.

*Rejected: a menu item on the record's form.* It would download only the default format, and it adds to FormView, which another stream owns.

### The button is not a write

Downloading changes nothing, so the button is not in `<Writes>`: someone viewing as another person may download what that person may read. The server records the print.

### The Admin's button downloads the page shown

The print page sends the format and letterhead it shows, or the plain layout and none where the person can't read the formats, so the PDF never differs from the page beside it.

*Rejected: leave the server to pick its defaults.* It reads print formats and letterheads without the person's rights, so a reader who sees the plain layout would get the default format and letterhead.
