/** #1656: the plain version of a tag, for comparing: "Follow up", "follow-up" and "FOLLOW UP" are one tag. A tag is shown
 *  as it was typed and matched by this, on the server (tag_link.tag_key) and on the screen. */
export const tagKey = (tag: string): string => tag.normalize('NFC').toLowerCase().replace(/[\s_-]/g, '') || tag.trim()
