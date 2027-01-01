/** Display advice for an already readable row, never authorization for a write.
 * Mutation endpoints recheck permissions, current state and validation. */
export interface RowCapabilities {
  write: boolean
  /** #1966: a Delete of this row keeps it, so it asks nothing and can be undone. The server says; a screen never guesses. */
  keeps?: boolean
  rename: boolean
  delete: boolean
  submit: boolean
  cancel: boolean
  amend: boolean
  /** #859: retire needs the delete right; reactivate the write right. */
  retire: boolean
  reactivate: boolean
  /** #859: a System Manager may delete the row permanently, with its history. */
  purge: boolean
  assign: boolean
  tag: boolean
  comment: boolean
  upload: boolean
}
