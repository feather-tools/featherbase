// What of an app others may already have: its declaration on the main branch. A generator asks it whether a change
// needs an upgrade step, and doctor what the app is measured against.
import { baseCommit, before } from '../validate'

/** Where the main branch is looked for, in order. HEAD: a repository with no main branch has only its last commit. */
const MAIN = ['origin/HEAD', 'origin/main', 'main', 'HEAD']

export interface MainBranch {
  /** The name it was found under. */
  ref: string
  /** A JSON file of the app's folder where this branch left the main one, and as the main one has it now. */
  then(file: string): Record<string, any> | undefined
  now(file: string): Record<string, any> | undefined
}

/** The main branch of the repository an app is in, or null where there is no history to compare with. */
export function mainBranch(folder: string, since?: string): MainBranch | null {
  for (const ref of since ? [since] : MAIN) {
    const commit = baseCommit(folder, ref)
    if (commit) return {
      ref,
      then: (file) => before(folder, commit, file) as Record<string, any> | undefined,
      now: (file) => before(folder, ref, file) as Record<string, any> | undefined,
    }
  }
  return null
}
