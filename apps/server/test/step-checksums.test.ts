// #1694: an installed app's ledger records a checksum per upgrade step. An
// upgrade accepts the record only for the same step, unedited, and the
// checksum of a step never moves when the parser learns a new field.
import { describe, expect, it } from 'vitest'
import { checkUpgradeDeclarations, parseManifest, type DeclaredVersion } from '../src/runtime-packages'
import { checksum, migrationLedger, recordsStep } from '../src/runtime-migrations'
import { addLogAsBefore1587, addLogAsSince1587, ledgerOf, otherVersion } from './step-checksums-world'

const declared = (manifest: Record<string, unknown>): DeclaredVersion => {
  const { version, ...declaration } = manifest
  return { version: String(version), manifest: parseManifest(declaration), packageName: '@featherbase-test/other' }
}
const upgrade = (installed: { id: string; checksum: string }[], target = otherVersion('0.0.3')) =>
  checkUpgradeDeclarations('other', declared(otherVersion('0.0.2')), declared(target), installed)

describe('upgrade step checksums', () => {
  // Pinned: a field the parser learns later (here kept_for_later and width, which it does not know) must not
  // move these. They are the checksums of the steps exactly as written.
  it('a step is checksummed as written, fields the parser does not know included', () => {
    const later = { id: 'add_later', fromVersion: '0.0.1', toVersion: '0.0.2', operations: [{ kind: 'addTable', table: {
      name: 'other.later', label: 'Later', module: 'Other', kept_for_later: true, columns: [{ column_name: 'note', column_type: 'Data', width: 120 }] } }] }
    const { version: _v, ...declaration } = otherVersion('0.0.3')
    const steps = parseManifest({ ...declaration, migrations: [...declaration.migrations, { ...later, fromVersion: '0.0.3', toVersion: '0.0.4' }] }).migrations
    expect(migrationLedger(steps)).toEqual([
      { id: 'add_log', checksum: '0bb320fb2494e94792802ecd84429f62bd42aa8d3ac9cebda3381d37b684a0ee', written: true },
      { id: 'add_notes', checksum: '98005e070e6d97bf446916b83860d07e33dc95acbba50906e85fbb47408c049e', written: true },
      { id: 'add_later', checksum: checksum({ ...later, fromVersion: '0.0.3', toVersion: '0.0.4' }), written: true },
    ])
    expect(checksum(later)).toBe('79b9646565d5e4dafefbecf4461f4f37e7ccaea1d77859e478304f5ba3bf7c3a')
  })

  it('an unedited step recorded by the platform before #1587 is accepted, and the upgrade records it as written', () => {
    const { ledger } = upgrade(ledgerOf(addLogAsBefore1587()))
    expect(ledger).toEqual(migrationLedger(declared(otherVersion('0.0.3')).manifest.migrations))
  })

  it('an unedited step recorded by the platform between #1587 and #1694 is accepted', () => {
    expect(() => upgrade(ledgerOf(addLogAsSince1587()))).not.toThrow()
  })

  it('an unedited step recorded as written is accepted', () => {
    expect(() => upgrade(migrationLedger(declared(otherVersion('0.0.2')).manifest.migrations))).not.toThrow()
  })

  it('a step edited since an older platform recorded it is refused', () => {
    expect(() => upgrade(ledgerOf(addLogAsBefore1587()), otherVersion('0.0.3', { label: 'Remark' })))
      .toThrow('Migration checksum history changed or was omitted')
  })

  it('a step whose history setting was edited since the platform recorded it with that setting is refused', () => {
    expect(() => upgrade(ledgerOf(addLogAsSince1587()), otherVersion('0.0.3', { trackChanges: true })))
      .toThrow('Migration checksum history changed or was omitted')
    expect(() => upgrade(migrationLedger(declared(otherVersion('0.0.2')).manifest.migrations), otherVersion('0.0.3', { trackChanges: true })))
      .toThrow('Migration checksum history changed or was omitted')
  })

  // The case that stopped Jeyarama's staging deploy: a dropTable step whose snapshot of the Table it drops
  // writes track_changes, recorded by the platform before #1587.
  it('a dropTable step recorded by the platform before #1587 is recorded by it, and an edit to it is not', () => {
    const table = { name: 'other.old', label: 'Old', track_changes: true, columns: [{ column_name: 'note', column_type: 'Data', optional_link: false }] }
    const step = (label: string) => ({ id: 'drop_old', fromVersion: '0.0.3', toVersion: '0.0.4',
      operations: [{ kind: 'dropTable', table: { ...table, label } }] })
    const { version: _v, ...declaration } = otherVersion('0.0.3')
    const [, , parsed] = parseManifest({ ...declaration, migrations: [...declaration.migrations, step('Old')] }).migrations
    const asBefore1587 = (label: string) => ({ ...step(label), operations: [{ kind: 'dropTable',
      table: { name: 'other.old', label, columns: [{ column_name: 'note', column_type: 'Data' }] } }] })
    expect(recordsStep({ id: 'drop_old', checksum: checksum(asBefore1587('Old')) }, parsed)).toBe(true)
    expect(recordsStep({ id: 'drop_old', checksum: checksum(asBefore1587('Older')) }, parsed)).toBe(false)
  })

  // Review of #1694: the older readings are only for entries an older platform made. A step this platform
  // recorded as written that gains a setting since is edited, even one the older parser dropped.
  it('a setting added to a step this platform recorded as written is refused', () => {
    const withSetting = otherVersion('0.0.3')
    const plain = otherVersion('0.0.2')
    for (const manifest of [withSetting, plain]) for (const t of [manifest.tables.at(-1), manifest.migrations[0].operations[0].table]) {
      delete t.track_changes; delete t.sort_column; delete t.sort_order
      for (const column of t.columns) delete column.description
    }
    withSetting.tables.at(-1).track_changes = false
    withSetting.migrations[0].operations[0].table.track_changes = false
    const recorded = migrationLedger(declared(plain).manifest.migrations)
    expect(() => checkUpgradeDeclarations('other', declared(plain), declared(withSetting), recorded))
      .toThrow('Migration checksum history changed or was omitted')
  })

  it('a recorded step under another id is refused', () => {
    const [entry] = ledgerOf(addLogAsBefore1587())
    expect(() => upgrade([{ ...entry, id: 'add_other' }])).toThrow('Migration checksum history changed or was omitted')
  })
})

// #2030: two sites reached one version by different steps, each from its own copy of the app. The joined app names the
// other steps, and a site that took exactly those goes on from the version it holds.
describe('a version reached by other steps', () => {
  const joined = (steps?: string[], version = '0.0.2') => ({ ...otherVersion('0.0.3'), ...(steps ? { otherHistories: [{ version, steps }] } : {}) })
  const taken = [{ id: 'log_first_try', checksum: 'a'.repeat(64) }, { id: 'log_at_last', checksum: 'b'.repeat(64) }]

  it('goes on from the version it holds, and ends with the joined history', () => {
    const { pending, ledger } = upgrade(taken, joined(['log_first_try', 'log_at_last']))
    expect(pending.map(step => step.id)).toEqual(['add_notes'])
    expect(ledger.map(step => step.id)).toEqual(['add_log', 'add_notes'])
  })

  it.each([
    ['that the app does not name', undefined, taken],
    ['in another order', ['log_at_last', 'log_first_try'], taken],
    ['one of which the site lacks', ['log_first_try', 'log_at_last'], taken.slice(0, 1)],
    ['one of which the app does not name', ['log_first_try'], taken],
  ])('is refused for steps %s', (_why, named, steps) => {
    expect(() => upgrade(steps, joined(named))).toThrow('Migration checksum history changed or was omitted')
  })

  it('must be a version the app has a step to', () => {
    expect(() => declared(joined(['log_first_try'], '0.9.9'))).toThrow('otherHistories names version 0.9.9, which no upgrade step reaches')
  })

  it('is refused at another version than the one named', () => {
    expect(() => upgrade(taken, joined(['log_first_try', 'log_at_last'], '0.0.3'))).toThrow('Migration checksum history changed or was omitted')
  })

  it('is refused when its Tables are not those the joined history had there', () => {
    const prior = otherVersion('0.0.2')
    prior.tables.at(-1).columns.push({ column_name: 'extra', label: 'Extra', column_type: 'Data' })
    expect(() => checkUpgradeDeclarations('other', declared(prior), declared(joined(['log_first_try', 'log_at_last'])), taken))
      .toThrow('Unsupported destructive or undeclared schema change')
  })

  it('the steps both histories share are still checked', () => {
    const shared = migrationLedger(declared(otherVersion('0.0.2')).manifest.migrations)
    const next = { ...otherVersion('0.0.3'), otherHistories: [{ version: '0.0.3', steps: ['notes_their_way'] }] }
    next.version = '0.0.4'; next.migrations.push({ id: 'nothing_more', fromVersion: '0.0.3', toVersion: '0.0.4', operations: [] })
    const from = (steps: { id: string; checksum: string }[]) => checkUpgradeDeclarations('other', declared(otherVersion('0.0.3')), declared(next), steps)
    const theirs = { id: 'notes_their_way', checksum: 'c'.repeat(64) }
    expect(from([...shared, theirs]).pending.map(step => step.id)).toEqual(['nothing_more'])
    expect(() => from([{ ...shared[0]!, checksum: 'd'.repeat(64) }, theirs])).toThrow('Migration checksum history changed or was omitted')
  })
})
