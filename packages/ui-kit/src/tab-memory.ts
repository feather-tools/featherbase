// What this browser tab remembers of one person, so that the next page it opens is drawn at once, with what the last
// one showed, and the server's answers replace it as they come. It is the tab's one memory: the platform's frame
// (apps/web/src/lib/frame-memory.ts) and a person's choices (saved-choice.ts) are kept in it, each part under its own
// key, so the platform's bar and an app's page, which are separate builds, never write over each other. It lives in the
// tab only (sessionStorage) and goes when the person signs out. For the platform's own code; an app's page uses
// useSavedChoice.

const PREFIX = 'featherbase:tab:'
const keyOf = (person: string, part: string) => `${PREFIX}${person}:${part}`

/** A part is read many times as a page is drawn: the same text is not parsed twice. */
const parsed = new Map<string, { text: string; value: unknown }>()

/** What the tab remembers for this person under `part`; undefined when nothing, or when its store is blocked. */
export function recall<T>(person: string, part: string): T | undefined {
  const key = keyOf(person, part)
  try {
    const text = sessionStorage.getItem(key)
    if (text === null) return undefined
    const before = parsed.get(key)
    if (before?.text === text) return before.value as T
    const value = JSON.parse(text) as T
    parsed.set(key, { text, value })
    return value
  } catch { return undefined }
}

export function remember(person: string, part: string, value: unknown): void {
  const key = keyOf(person, part)
  parsed.delete(key)
  try { sessionStorage.setItem(key, JSON.stringify(value)) } catch { /* full or blocked: nothing kept */ }
}

/** Forgets every person's memory in this tab. */
export function forgetTab(): void {
  parsed.clear()
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key)
  } catch { /* blocked: nothing was kept */ }
}

/** Who signed in on this browser, whoever they view as (#1222), on the platform's pages and an app's alike. */
export function signedInPerson(): string | undefined {
  try {
    const user = JSON.parse(localStorage.getItem('fc_user') ?? 'null') as { row_id?: unknown } | null
    return typeof user?.row_id === 'string' ? user.row_id : undefined
  } catch { return undefined }
}
