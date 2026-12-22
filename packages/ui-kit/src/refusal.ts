/** What a refused row says (#416): the server's message plus, when it names them, each refused column and why:
 *  "Invalid values for X" alone does not tell anyone which cell to fix. */
export function failureMessage(
  f: { message: string; fields?: Record<string, string> },
  columnLabel: (column: string) => string = (c) => c,
): string {
  const parts = Object.entries(f.fields ?? {}).map(([column, why]) => `${columnLabel(column)}: ${why}`)
  return parts.length ? `${f.message} — ${parts.join('; ')}` : f.message
}
