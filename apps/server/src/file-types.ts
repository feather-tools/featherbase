// What a file's declared type allows. It imports nothing: a record's history lists files (record-files.ts), and must not
// bring in the sign-in that serving one needs.

// #562: sound and video are a fixed list too, never a wildcard: an uploader
// could otherwise pick a type such as `video/xhtml+xml` that a browser may
// render as a document.
const SHOWN_IN_PLACE = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'application/pdf', 'text/plain',
  'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm', 'audio/mp4',
  'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime',
])

/** Whether a file of this declared type opens in the browser; any other is saved. */
export const shownInPlace = (declared: unknown) => SHOWN_IN_PLACE.has(mimeEssence(declared as string | null))

// A declared type reduced to its bare `type/subtype`, lowercased, with nothing
// after the first `;` or `,`. Anything that isn't a well-formed type becomes
// application/octet-stream.
export function mimeEssence(declared: string | null | undefined): string {
  const essence = (declared ?? '').split(/[;,]/)[0].trim().toLowerCase()
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(essence) ? essence : 'application/octet-stream'
}
