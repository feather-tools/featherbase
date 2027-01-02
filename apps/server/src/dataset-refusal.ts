/** A load that is not fit to be read (#1977): it is refused with this reason,
 *  and the last good one is kept. */
export class Refusal extends Error {}
export const refuse = (reason: string): never => { throw new Refusal(reason) }
