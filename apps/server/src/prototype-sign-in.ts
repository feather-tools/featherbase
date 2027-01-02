// #2034: a prototype's scratch site signs people in on this machine only. A client's site file brings its real sign-in
// methods along (a staff service, Google), and anything typed into such a method would be sent to the real service.
// `pnpm prototype` runs this once the site is up: every method but the local password is switched off. It refuses any
// database that is not a prototype's scratch one, so it can never switch a real site's sign-in off.
import { config } from './config'
import { sql } from './db'

const database = new URL(config.databaseUrl).pathname.slice(1)
if (!/^featherbase_prototype_[0-9a-f]{8}$/.test(database)) {
  console.error(`Not a prototype's scratch database: ${database || '(none)'}. Nothing was changed.`)
  process.exit(1)
}
const off = await sql`update sign_in_method set enabled = false where kind <> 'password' and enabled returning label`
console.log(JSON.stringify({ off: off.map((method) => String(method.label)) }))
await sql.end()
