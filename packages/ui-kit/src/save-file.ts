/** Saves a file the way a link with `download` would. */
export function saveFile(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
  // A browser may start the download after the click returns (Safari does): the address stays a minute.
  setTimeout(() => URL.revokeObjectURL(href), 60_000)
}
