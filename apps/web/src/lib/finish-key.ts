import { installFinishKey } from '@featherbase/ui-kit'
import { FINISH_SHORTCUT_DEF, addShortcut } from './shortcuts'

/** #1894: Cmd+Enter in any text box of this page, and its line on the Keyboard Shortcuts list. Called by both page
 *  entries, as request-trail is: the Admin's (main.tsx) and the shared bar's, which every app page loads. */
export function startFinishKey(): void {
  installFinishKey(document)
  addShortcut(FINISH_SHORTCUT_DEF)
}
