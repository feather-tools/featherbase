/** needs-column: what a field that needs another one says while that one is empty, on the form and in a
 *  refused save alike: "Pick a project first". `label` is the needed column's label. */
export function pickFirstMessage(label: string): string {
  const word = label.toLowerCase()
  return `Pick ${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word} first`
}

/** Whether a value leaves a column empty, for the column it needs. An unticked box is empty. */
export function isEmptyFor(columnType: string, value: unknown): boolean {
  return value == null || value === '' || (columnType === 'Check' && (value === false || value === 0 || value === '0'))
}
