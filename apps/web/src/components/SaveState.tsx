import { SaveState as KitSaveState } from '@featherbase/ui-kit'
import { PrincipalLink } from '../lib/people'
import { ActingBy, type ActingMark } from './ActAs'

/** #1267: a saved record's one save state, at the tab row's right end; the kit's (#1671), with who last changed it as
 *  a link to them. */
export function SaveState({ updatedBy, acting, ...shown }: {
  dirty: boolean
  savedHere: boolean
  savedAt: Date | null
  updatedAt: unknown
  updatedBy: unknown
  /** #1469: the last change was made by a tester acting as the person. */
  acting?: ActingMark
}) {
  const by = typeof updatedBy === 'string' && updatedBy ? updatedBy : null
  return <KitSaveState {...shown}
    by={by && <><PrincipalLink id={by} name={acting?.person === by ? acting.person_name : undefined} /><ActingBy mark={acting} beside={by} /></>} />
}
