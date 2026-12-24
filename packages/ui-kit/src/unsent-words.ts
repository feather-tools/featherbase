// #1777: what a person is writing on a record and has not sent, so it is there when the record's comments are drawn
// again: on another page of any app or the Admin, after Back, after a reload. It lives in the tab only
// (sessionStorage), under whose sign-in reads the page (the server's `viewer`), and goes when they sign out.

const PREFIX = 'featherbase:unsent:'

/** The boxes of one record, as one viewer left them: `new` for a new comment, or the id of the comment written under. */
export interface UnsentWords {
  of<T>(box: string): T | undefined
  /** null: sent, cancelled or cleared. */
  keep(box: string, words: object | null): void
}

/** Without a `viewer` nothing is kept: nobody has said whose the words would be. */
export function unsentWords(viewer: string | undefined, table: string, row: string): UnsentWords | undefined {
  if (!viewer) return undefined
  const at = (box: string) => PREFIX + JSON.stringify([viewer, table, row, box])
  return {
    of(box) {
      try { return JSON.parse(sessionStorage.getItem(at(box)) ?? 'null') ?? undefined } catch { return undefined }
    },
    keep(box, words) {
      try {
        if (words) sessionStorage.setItem(at(box), JSON.stringify(words))
        else sessionStorage.removeItem(at(box))
      } catch { /* full or blocked: the box works, and keeps nothing */ }
    },
  }
}

/** Signing out forgets everything unsent in this tab. */
export function forgetUnsentWords(): void {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key)
  } catch { /* blocked: nothing was kept */ }
}
