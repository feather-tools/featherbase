/** #1656: the plain version of a tag, for comparing: "Follow up", "follow-up" and "FOLLOW UP" are one tag. A tag is shown
 *  as it was typed and matched by this, on the server (tag_link.tag_key) and on the screen. */
export const tagKey = (tag: string): string => tag.normalize('NFC').toLowerCase().replace(/[\s_-]/g, '') || tag.trim()

/** #1867: the filter that keeps the rows carrying a tag: `['row_id', 'tagged', 'urgent']`. Two of them keep the rows that
 *  carry both. */
export const TAGGED = 'tagged'
export const tagFilter = (tag: string): [string, string, unknown] => ['row_id', TAGGED, tag]
/** The tag such a filter names; null for any other filter. */
export const filterTag = ([, op, value]: readonly [string, string, unknown]): string | null => (op === TAGGED ? String(value) : null)
