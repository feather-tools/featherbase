// The text of a PDF a test caught, read by the server's own PDF reader in plain Node: it does not load in a
// browser-like test environment (#1662).
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

export async function pdfText(blob: Blob): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'fb-pdf-'))
  try {
    const file = join(dir, 'caught.pdf')
    await writeFile(file, new Uint8Array(await blob.arrayBuffer()))
    const read = `const { PDFParse } = require('pdf-parse'); const fs = require('node:fs');
      new PDFParse({ data: new Uint8Array(fs.readFileSync(process.argv[1])) }).getText().then((r) => process.stdout.write(r.text))`
    return (await promisify(execFile)(process.execPath, ['-e', read, file], { cwd: resolve('../server') })).stdout
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
