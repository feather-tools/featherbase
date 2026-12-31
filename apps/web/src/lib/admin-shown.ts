// #1954: whether this document has shown a page of the Admin. Once it has, the person is working there.
let shown = false
export const adminIsShown = () => { shown = true }
export const hasShownAdmin = () => shown
/** For tests: the next page is a document of its own. */
export const forgetAdminShown = () => { shown = false }
