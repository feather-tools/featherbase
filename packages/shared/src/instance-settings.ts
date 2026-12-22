// Instance settings as code (#465, D2 and D5): the Tables a settings file may
// manage, and the one sentence a locked field shows. The server's scope and
// lock and the Admin form all read these, so the wording cannot drift.

/** The Tables whose fields a site file's settings may manage. */
export const INSTANCE_SETTINGS_TABLES = ['System Settings', 'Sign In Method', 'Scheduled Job', 'App Setting', 'Data Source', 'Approval Type', 'Metadata Override'] as const

/** The site file, as a client's repository names it (D1, #1637): its settings are applied from there. */
export const SITE_FILE = 'sites/<site>.json'

/** Under a field the last apply set: where the value is changed instead. */
export const MANAGED_FIELD_HINT = `Set in the site file (${SITE_FILE}). Change it there, then apply the file.`

/** First-run setup (#465 D9): the most people one setup may name. */
export const SETUP_MAX_PEOPLE = 20
