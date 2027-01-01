/** A window that is open over the page: a dialog, or a question that must be answered (ConfirmDialog, an alertdialog).
 *  The one selector for "a window is open", or "this is inside one": a key handler that stands down for windows uses
 *  this, so a new kind of window is named here once. A selector list: wrap it in `:is()` to join it to others. */
export const OPEN_WINDOW = '[role="dialog"],[role="alertdialog"]'
