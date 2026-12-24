// A file of rows for a spreadsheet, the same wherever a page offers one.

export type CsvCells = (string | number)[][]

// A spreadsheet runs a CSV cell that starts like a formula, whoever typed it: a leading apostrophe keeps it text. A
// number is left as it is. (An XLSX cell says for itself that it is text.)
const asText = (value: string) => (/^[=+\-@\t\r]/.test(value) && Number.isNaN(Number(value)) ? `'${value}` : value)
function quoted(value: string | number): string {
  const text = typeof value === 'string' ? asText(value) : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Rows as the text of a CSV file, the headings being the first row. A cell that a spreadsheet would run as a formula is
 *  kept as text. `saveFile(new Blob([csvText(rows)], { type: 'text/csv' }), 'people.csv')` saves it. */
export const csvText = (cells: CsvCells): string => cells.map((row) => row.map(quoted).join(',')).join('\n')
