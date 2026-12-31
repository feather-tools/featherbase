/** #1945: why a MotherDuck login will never be linked to a person (MotherDuck Account, `outside_kind`). */
export const OUTSIDE_KINDS = ['Resigned', 'Consultant', 'Vendor', 'Shared Login', 'Service Account'] as const
export type OutsideKind = (typeof OUTSIDE_KINDS)[number]
