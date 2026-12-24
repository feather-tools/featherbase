// #1410 (ADR 0032): what a page in its frame and the shell around it tell each other, over one MessagePort. The page
// reads and saves by itself, with the person's own sign-in; this is only for what the shell draws around it.
import type { PageFacts } from 'shared'

export interface PageOpening {
  html: string
  title: string
  /** The query string of the page's address in the shell: where its lists keep their filters and a script its choices. */
  search: string
  theme: 'light' | 'dark'
  facts: PageFacts
}
/** A button the page asked the shell to draw in the page's header. */
export interface HeaderAction { label: string; primary: boolean; disabled: boolean }

export type FromFrame =
  | { say: 'search'; search: string }
  | { say: 'open'; href: string; newTab: boolean }
  | { say: 'toast'; message: string; tone: 'positive' | 'negative' }
  | { say: 'header'; actions: HeaderAction[] }
  | { say: 'problem'; message: string }
  /** The page has unsaved typing in one of its forms. */
  | { say: 'unsaved'; unsaved: boolean }

export type FromShell =
  | { say: 'page'; page: PageOpening }
  | { say: 'press'; action: number }
  | { say: 'theme'; theme: 'light' | 'dark' }
