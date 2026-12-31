import { useRef, type ChangeEvent, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react'

/** #1474: a form's guard against a password filler: a browser extension that types the site's saved login into a box
 *  that looks like a sign-in field, as the form loads. That is no one's edit, so the field keeps its value and the form
 *  stays clean. Spread it on the element around the fields: `<form {...useScriptFillGuard()}>`.
 *
 *  A script's typing counts only in the field the person is in: where they pressed the pointer or a key since it last
 *  lost the focus. The focus itself proves nothing, as a filler sets it. So a text expander still works: its shortcut is
 *  typed there. Typing, a real paste and the browser's own autofill are trusted events, and always count. */
export function useScriptFillGuard() {
  const personIn = useRef<EventTarget | null>(null)
  const entered = (e: PointerEvent | KeyboardEvent) => { if (e.isTrusted) personIn.current = e.target }
  return {
    onPointerDownCapture: entered,
    onKeyDownCapture: entered,
    // A press on the next field comes before this one's blur, so only the field they were in is left. The whole window
    // losing the focus (a text expander's own window) leaves the person in the field.
    onBlurCapture: (e: FocusEvent) => { if (e.target === personIn.current && e.target !== document.activeElement) personIn.current = null },
    // Stopped here, the field's own onChange never runs, and React puts the field's value back at once: the `change`
    // event a filler sends next then finds nothing changed. A choice (<select>) has no inputType, so it always counts.
    onChangeCapture: (e: ChangeEvent) => {
      const input = e.nativeEvent as InputEvent
      if (!input.isTrusted && input.inputType && e.target !== personIn.current) e.stopPropagation()
    },
  }
}
