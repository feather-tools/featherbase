/** Whether a comment, a reply or a change to the request is being written on the open ticket: the list then leaves it where it
 *  is. Leaving it loses nothing: the platform keeps what is not sent, and brings it back with the ticket. */
export const halfWritten = () => Boolean(document.querySelector('[data-testid=edit-request][data-touched]'))
  || [...document.querySelectorAll<HTMLTextAreaElement>('[data-testid=conversation] textarea')].some((box) => box.value.trim())
