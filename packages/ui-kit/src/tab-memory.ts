// What this browser remembers of one person, so that the next page it opens is drawn at once, with what the last one
// showed, and the server's answers replace it as they come. The platform's frame (apps/web/src/lib/frame-memory.ts) and
// a person's choices (saved-choice.ts) are kept here, each part under its own key, so the platform's bar and an app's
// page, which are separate builds, never write over each other. A part is the tab's (sessionStorage), where no other tab
// writes over it, or the whole browser's (localStorage), so a new tab has it too. It goes when the person signs out. For
// the platform's own code; an app's page uses useSavedChoice.

const PREFIX = 'featherbase:seen:'
const keyOf = (person: string, part: string) => `${PREFIX}${person}:${part}`

type Where = 'tab' | 'browser'
const storeOf = (where: Where): Storage => (where === 'tab' ? sessionStorage : localStorage)

/** A part is read many times as a page is drawn: the same text is not parsed twice. */
const parsed = new Map<string, { text: string; value: unknown }>()

/** What is remembered for this person under `part`; undefined when nothing, or when the store is blocked. */
export function recall<T>(person: string, part: string, where: Where = 'tab'): T | undefined {
  const key = keyOf(person, part)
  try {
    const text = storeOf(where).getItem(key)
    if (text === null) return undefined
    const before = parsed.get(key)
    if (before?.text === text) return before.value as T
    const value = JSON.parse(text) as T
    parsed.set(key, { text, value })
    return value
  } catch { return undefined }
}

export function remember(person: string, part: string, value: unknown, where: Where = 'tab'): void {
  const key = keyOf(person, part)
  parsed.delete(key)
  try { storeOf(where).setItem(key, JSON.stringify(value)) } catch { /* full or blocked: nothing kept */ }
}

/** Forgets what is remembered of this person, or of everyone, in this tab and in the browser. */
export function forgetPerson(person?: string): void {
  const prefix = person === undefined ? PREFIX : keyOf(person, '')
  parsed.clear()
  for (const where of ['tab', 'browser'] as const) {
    try {
      for (const key of Object.keys(storeOf(where))) if (key.startsWith(prefix)) storeOf(where).removeItem(key)
    } catch { /* blocked: nothing was kept */ }
  }
}

/** Who signed in on this browser, whoever they view as (#1222), on the platform's pages and an app's alike. */
export function signedInPerson(): string | undefined {
  try {
    const user = JSON.parse(localStorage.getItem('fc_user') ?? 'null') as { row_id?: unknown } | null
    return typeof user?.row_id === 'string' ? user.row_id : undefined
  } catch { return undefined }
}
