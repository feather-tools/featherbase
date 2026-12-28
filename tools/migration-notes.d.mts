export interface MigrationNote { changes: string; undo: boolean; why: string }
export function readNote(text: string): MigrationNote | null
export function noteProblem(file: string, text: string): string | null
export function migrationNames(folder: string): string[]
export function checkFolder(folder: string): { silent: string[]; problems: string[] }
