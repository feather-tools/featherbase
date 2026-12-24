// A person's own choices in one app (#1673, #1800), as the server keeps them and a page draws them: each under its name.
// A choice kept for each list or record is one choice, `{ per: [[which, value], …] }`, the one saved last first; past
// CHOICE_KB the ones saved longest ago make room, so a name per record never fills the store.

/** The app whose choices are the platform's own: the Admin, the account pages and the frame around every app. */
export const PLATFORM_CHOICES = 'featherbase'
export const CHOICE_KB = 8

export type OwnChoices = Readonly<Record<string, unknown>>
type PerChoice = { per: [which: string, value: unknown][] }

/** How large a value is as kept. */
export const choiceBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

const entriesOf = (kept: unknown): PerChoice['per'] => {
  const per = (kept as PerChoice | null | undefined)?.per
  return Array.isArray(per) ? per.filter(Array.isArray) : []
}
const own = (choices: OwnChoices, name: string) => (Object.hasOwn(choices, name) ? choices[name] : undefined)

/** The choice under `name` (for `per`, when it is kept for each list or record), or undefined when there is none. */
export const choiceIn = (choices: OwnChoices, name: string, per?: string): unknown =>
  per === undefined ? own(choices, name) : entriesOf(own(choices, name)).find(([which]) => which === per)?.[1]

/** The choices with one changed; null clears it. */
export function withChoice(choices: OwnChoices, name: string, value: unknown, per?: string): OwnChoices {
  let next = value
  if (per !== undefined) {
    const others = entriesOf(own(choices, name)).filter(([which]) => which !== per)
    const entries: PerChoice['per'] = value === null ? others : [[per, value], ...others]
    while (entries.length > 1 && choiceBytes({ per: entries }) > CHOICE_KB * 1024) entries.pop()
    next = entries.length ? { per: entries } : null
  }
  const { [name]: _before, ...rest } = choices
  return next === null ? rest : { ...rest, [name]: next }
}
