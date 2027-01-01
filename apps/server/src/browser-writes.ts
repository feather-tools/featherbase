// #1800: where a page's source writes to the browser's own storage. A person's choice kept there stays in one browser;
// kept with useSavedChoice (@featherbase/ui-kit) it follows them to every device. `featherbase validate` lists these for
// an app, and apps/web/test/saved-choices-guard.test.ts holds the platform's own pages to the few that have a reason.

const COMMENT = /(?<![\w*])\/\*[\s\S]*?\*\/|(?<![:'"`\\])\/\/.*$/gm
const WRITE = /\.\s*setItem\s*(?:\?\.\s*)?\(|\b(?:localStorage|sessionStorage)\s*(?:\[[^\]]+\]|\.\s*(?!getItem\b|removeItem\b|setItem\b|clear\b|length\b|key\b)[\w$]+)\s*=(?!=)/g

/** A source with its comments blanked, every line where it was. `image/*` and `src/**` are patterns in a string, not comments. */
export const withoutComments = (source: string) => source.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, ' '))

/** The lines that write to localStorage or sessionStorage, by number. Comments don't count. */
export function browserWrites(source: string): number[] {
  const code = withoutComments(source)
  return [...code.matchAll(WRITE)].map((match) => code.slice(0, match.index).split('\n').length)
}
