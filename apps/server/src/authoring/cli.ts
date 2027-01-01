// The process behind `featherbase make:…` and `featherbase doctor` (tools/featherbase.mjs). Like validate-cli.ts, its own
// entry: it must start without a database.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { processIO, type CommandIO } from '../command-io'
import { doctor, formatDoctor } from './doctor'
import { GENERATORS, MakeError, type Made } from './make'

function formatMade({ app, version, created, changed, next }: Made): string {
  return [
    `${app} ${version}`,
    ...created.map((file) => `  + ${file}`), ...changed.map((file) => `  ~ ${file}`),
    'Next', ...next.map((line) => `  - ${line}`), '  - Ask whether it is ready: featherbase doctor',
  ].join('\n')
}

/** 0 when it was done or everything passed, 1 when not, 2 when the command itself was not understood. */
export async function main(argv: string[], io: CommandIO): Promise<number> {
  let json = false
  try {
    const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: {
      cwd: { type: 'string' }, json: { type: 'boolean' }, app: { type: 'string' }, table: { type: 'string' },
      title: { type: 'string' }, since: { type: 'string' }, quick: { type: 'boolean' },
    } })
    json = Boolean(values.json)
    // Where the person ran the command: tools/featherbase.mjs starts this process in apps/server.
    const cwd = values.cwd ?? process.cwd()
    const [command = '', ...rest] = positionals
    if (command === 'doctor') {
      const report = await doctor({ paths: rest, cwd, since: values.since, quick: values.quick })
      io.out(json ? JSON.stringify(report, null, 2) : formatDoctor(report))
      return report.ok ? 0 : 1
    }
    const generate = GENERATORS[command]
    if (!generate) throw new Error(`Unknown command "${command}"`)
    const [name, ...columns] = rest
    const made = await generate({ cwd, name, columns, app: values.app, table: values.table, title: values.title })
    io.out(json ? JSON.stringify({ ok: true, ...made }, null, 2) : formatMade(made))
    return 0
  } catch (error) {
    const { message } = error as Error
    if (json) io.out(JSON.stringify({ ok: false, error: message }, null, 2))
    else io.err(`Featherbase: ${message}`)
    return error instanceof MakeError ? 1 : 2
  }
}

// Run as a process (`tsx src/authoring/cli.ts`), not when imported by a test.
/* v8 ignore next 3 -- entry-point guard; proven by the subprocess test in tools/featherbase.test.mjs */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2), processIO))
}
