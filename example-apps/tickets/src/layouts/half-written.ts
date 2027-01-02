// The platform's comment box and the Edit Request form keep what is typed in them only while they are on the page.
/** Whether the open ticket has a comment, a reply or a request that is written and not sent. */
export const halfWritten = () => Boolean(document.querySelector('[data-testid=edit-request][data-touched]'))
  || [...document.querySelectorAll<HTMLTextAreaElement>('[data-testid=conversation] textarea')].some((box) => box.value.trim())
/** Asks before that is lost. */
export const mayLeave = () => !halfWritten() || window.confirm('What you are writing on this ticket is not sent yet. Leave it?')
