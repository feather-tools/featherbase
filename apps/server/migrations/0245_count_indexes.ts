// #2001: a Count that was saved before its index was made gets one: an index on the Reference column it counts
// through, without which every row of a list scans the whole counted Table.
import { indexCountedLinks } from '../src/table-engine'

export async function up() {
  await indexCountedLinks()
}
