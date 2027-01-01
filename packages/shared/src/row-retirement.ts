// #859 (ADR 0019): whether a Table's rows can be retired. One rule for the
// server (which enforces it) and the Admin (which only offers what it allows):
// a plain Table that stores its own rows and is not one of the engine's own.
export function canRetire(meta: { name: string; kind?: string | null; data_source?: string | null; system_written?: boolean | null } | null | undefined): boolean {
  if (!meta) return false
  return (meta.kind ?? 'table') === 'table' && !meta.data_source && !meta.system_written
    && meta.name !== 'Table' && meta.name !== 'Column'
    // #1060: a grant ends by unticking it under Who Can Use It; retiring never changes who may see what.
    && meta.name !== 'Permission'
    // #1453: likewise a role from the org chart ends by deleting its rule; the job reads every rule row
    && meta.name !== 'Org Chart Role Rule'
}

/** #1966: whether a Table keeps the rows deleted from it, so that a delete is never refused for the row's history and
 *  all of it can come back. A person's own Tables do. The platform's own records (a comment, a file, a tag) have their
 *  own ends. */
export function keepsDeleted(meta: (Parameters<typeof canRetire>[0] & { system?: boolean | null; decides_scope?: boolean | null; /** The server's own answer, where it gave one: it knows what a screen cannot, such as what an app reads to decide access. */ keeps_deleted?: boolean | null }) | null | undefined): boolean {
  if (meta?.keeps_deleted != null) return meta.keeps_deleted
  return canRetire(meta) && !meta?.system && !meta?.decides_scope
}
