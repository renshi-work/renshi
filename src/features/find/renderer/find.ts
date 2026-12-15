import { useSyncExternalStore } from 'react'
import type { FindCommand } from '../shared'
import { systemClient } from '@/lib/clients'

/*
 * Find in documents (⌘F on an artifact's page or file, on Notes), VS Code's find widget floating in
 * the document's top right corner: the matching rules, what is remembered until quit (query, toggles, the replace
 * row, histories) and the registry of the view on screen that the menu's find commands go to.
 * The browser's find is its own (main's findInPage); WorkspacePanel registers it as a host like the others.
 */

// ---- matching -------------------------------------------------------------------------------

export interface FindOptions {
  matchCase: boolean
  wholeWord: boolean
  regex: boolean
}

/** More matches than this are not counted ("1000+"): a pattern can match every character of a long page. */
export const FIND_LIMIT = 1000

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * One RegExp per query: null for an empty query, 'invalid' for a pattern that does not compile. Case is
 * ignored unless Match case, accents never are; a whole word may not touch a letter, digit or underscore
 * in any script. JavaScript syntax in Unicode mode.
 */
export function findPattern(query: string, options: FindOptions): RegExp | 'invalid' | null {
  if (!query) return null
  let source = options.regex ? query : escapeRegExp(query)
  if (options.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`
  try {
    return new RegExp(source, options.matchCase ? 'gu' : 'giu')
  } catch {
    return 'invalid'
  }
}

/** Why a regular expression does not compile, for the callout: the engine's message without the pattern it repeats. */
export function regexError(query: string): string {
  try {
    new RegExp(query, 'u')
  } catch (err) {
    const { message } = err as Error
    const reason = message.slice(message.lastIndexOf(': ') + 2)
    if (message.includes(': ') && reason) return `Invalid regular expression: ${reason[0].toLowerCase()}${reason.slice(1)}`
  }
  return 'Invalid regular expression'
}

/** A match in one block of text: offsets, and the match with its groups (0 = the whole match). */
export interface TextMatch {
  index: number
  end: number
  groups: string[]
}

/**
 * The matches of `pattern` in one block of text (a paragraph, a line, a cell), appended to `out` until
 * it holds `limit`. Zero-length matches are skipped.
 */
export function matchBlock(text: string, pattern: RegExp, limit: number, out: TextMatch[], offset = 0) {
  pattern.lastIndex = 0
  while (out.length < limit) {
    const m = pattern.exec(text)
    if (!m) return
    if (m[0] === '') {
      // Step over the whole character: in Unicode mode a surrogate pair is one.
      pattern.lastIndex += (text.codePointAt(pattern.lastIndex) ?? 0) > 0xffff ? 2 : 1
      continue
    }
    out.push({ index: offset + m.index, end: offset + m.index + m[0].length, groups: m.map((g) => g ?? '') })
  }
}

/** The text that replaces one match: $1…$99, $& and $$ with Regular expression on, Preserve case after. */
export function replacementFor(replace: string, groups: string[], options: FindOptions & { preserveCase: boolean }): string {
  let text = replace
  if (options.regex) {
    text = replace.replace(/\$(\$|&|\d{1,2})/g, (all, key: string) => {
      if (key === '$') return '$'
      if (key === '&') return groups[0]
      const n = Number(key)
      if (n > 0 && n < groups.length) return groups[n]
      // $12 with one group: $1 then "2", as JavaScript does.
      if (key.length === 2 && Number(key[0]) > 0 && Number(key[0]) < groups.length) return groups[Number(key[0])] + key[1]
      return all
    })
  }
  return options.preserveCase ? withCaseOf(groups[0], text) : text
}

/** VS Code's Preserve case: lowercase, UPPERCASE or Capitalised like the match; anything else as typed. */
export function withCaseOf(match: string, text: string): string {
  const lower = match.toLowerCase()
  const upper = match.toUpperCase()
  if (lower === upper) return text
  if (match === upper) return text.toUpperCase()
  if (match === lower) return text.toLowerCase()
  const first = match.charAt(0)
  if (first !== first.toLowerCase() && match.slice(1) === match.slice(1).toLowerCase()) return text.charAt(0).toUpperCase() + text.slice(1)
  return text
}

// ---- a view that can be searched ----------------------------------------------------------------

export interface FindResult {
  count: number
  /** The current match, -1 when there is none. */
  index: number
  /** More than FIND_LIMIT matches. */
  capped: boolean
}

export const NO_RESULT: FindResult = { count: 0, index: -1, capped: false }

/** "3 of 12", "No results", or nothing before a search. */
export function countLabel(result: FindResult | null): string {
  if (!result) return ''
  if (result.count === 0) return 'No results'
  const total = result.capped ? `${FIND_LIMIT}+` : String(result.count)
  return result.index < 0 ? total : `${result.index + 1} of ${total}`
}

/**
 * The document or file a find row searches: the editor of an artifact or of Notes (core's editor/find-editor.ts),
 * or code and tables through the CSS Custom Highlight API (use-dom-find.ts).
 */
export interface FindTarget {
  /** Searches (null clears): the current match becomes the first one at or after what is on screen. */
  search(pattern: RegExp | null): void
  /** The next / previous match, after the last comes the first; scrolled to when out of view. */
  step(offset: 1 | -1): void
  /** Limits the search to the selection (false when nothing is selected), or lifts the limit. */
  setRange(on: boolean): boolean
  /** Find closed: the highlights go, and the document takes the focus with the current match selected. */
  close(): void
  /** The selected text, for seeding the query. */
  selectionText(): string
  result(): FindResult
  /** Where the matches are, as fractions of the scroller's height, for the scrollbar lane. */
  marks(): { at: number; current: boolean }[]
  /** Called when the matches or the current one change (typing, the agent's writes, a step). */
  subscribe(listener: () => void): () => void
  /** Editable documents only: replaces the current match (`make` gets its groups) and moves to the next. */
  replace?(make: (groups: string[]) => string): boolean
  /** Replaces every match in one step; returns how many. */
  replaceAll?(make: (groups: string[]) => string): number
  undo?(): boolean
  redo?(): boolean
}

/**
 * The height at the top of a scroller that the find widget floats over (use-find-room.ts keeps it as the scroller's
 * scroll padding): what is behind it counts as off screen.
 */
export const coveredTop = (scroller: HTMLElement): number => parseFloat(scroller.style.scrollPaddingTop) || 0

/** Puts a match in the middle of the scroller's open part when it is not in view there (24 px in from the edges); no animation. */
export function reveal(scroller: HTMLElement | null, top: number, bottom: number) {
  if (!scroller) return
  const box = scroller.getBoundingClientRect()
  const open = box.top + coveredTop(scroller)
  if (top >= open + 24 && bottom <= box.bottom - 24) return
  scroller.scrollTop += (top + bottom) / 2 - (open + box.bottom) / 2
}

// ---- remembered until quit ---------------------------------------------------------------------

export interface FindMemory {
  /** The row is open (it stays open between artifacts and files; leaving the tab closes it). */
  open: boolean
  /** The replace row is unfolded. */
  unfolded: boolean
  query: string
  replacement: string
  options: FindOptions
  preserveCase: boolean
  /** A field to take the caret: bumped by ⌘F, ⌥⌘F. */
  focus: { n: number; field: 'find' | 'replace' }
}

let memory: FindMemory = {
  open: false,
  unfolded: false,
  query: '',
  replacement: '',
  options: { matchCase: false, wholeWord: false, regex: false },
  preserveCase: false,
  focus: { n: 0, field: 'find' }
}
const memoryListeners = new Set<() => void>()

export function setFindMemory(patch: Partial<FindMemory>) {
  memory = { ...memory, ...patch }
  for (const listener of memoryListeners) listener()
}

export function findMemory(): FindMemory {
  return memory
}

export function useFindMemory(): FindMemory {
  return useSyncExternalStore(
    (listener) => {
      memoryListeners.add(listener)
      return () => memoryListeners.delete(listener)
    },
    () => memory
  )
}

/** The focus request a find row last carried out: a row mounted later (another artifact) does not take the caret again. */
let focusHandled = 0
export function claimFocusRequest(n: number): boolean {
  if (n === focusHandled) return false
  focusHandled = n
  return true
}

const HISTORY_SIZE = 20
const histories: Record<'find' | 'replace', string[]> = { find: [], replace: [] }

/** Adds a query or a replacement to its history (↑ / ↓ in the fields), most recent last. */
export function rememberFind(kind: 'find' | 'replace', value: string) {
  if (!value) return
  const list = histories[kind].filter((v) => v !== value)
  list.push(value)
  histories[kind] = list.slice(-HISTORY_SIZE)
}

/** The entry before (-1) or after (1) `value` in a history, or null at its end. */
export function historyEntry(kind: 'find' | 'replace', value: string, direction: -1 | 1): string | null {
  const list = histories[kind]
  if (list.length === 0) return null
  const at = list.lastIndexOf(value)
  const next = at < 0 ? (direction < 0 ? list.length - 1 : -1) : at + direction
  return next >= 0 && next < list.length ? list[next] : null
}

/** A selection to search for: one line only, escaped when Regular expression is on. */
export function seedQuery(selection: string, options: FindOptions): string | null {
  if (!selection || selection.includes('\n')) return null
  return options.regex ? escapeRegExp(selection) : selection
}

// ---- the view on screen ------------------------------------------------------------------------

export type { FindCommand }

/** What a key forwarded from a menu accelerator means while a find field has the focus. */
export type FindForward = 'whole-word' | 'in-selection' | 'undo' | 'redo'

/**
 * Something on screen the menu's find commands go to when no browser is: a document's find row
 * (use-find.tsx), the browser on screen's find (WorkspacePanel) or Settings' search.
 */
export interface FindHost {
  command(command: FindCommand): void
  /** A forwarded key; true when it was taken. */
  forward?(what: FindForward): boolean
}

const hosts: { host: FindHost; scope: string }[] = []
/** Scopes not on screen: the workspace while it is collapsed. */
const hidden = new Set<string>()
let reported: boolean | null = null

function report() {
  const available = !!findHost()
  if (available === reported) return
  reported = available
  systemClient.setFindAvailable(available)
}

/** The view on screen takes the find commands until it unmounts (the last one registered wins). */
export function registerFindHost(host: FindHost, scope = ''): () => void {
  const entry = { host, scope }
  hosts.push(entry)
  report()
  return () => {
    const at = hosts.indexOf(entry)
    if (at >= 0) hosts.splice(at, 1)
    report()
  }
}

/** Hides the hosts of a scope ('workspace' while it is collapsed) from the find commands. */
export function setFindScopeHidden(scope: string, on: boolean) {
  if (on) hidden.add(scope)
  else hidden.delete(scope)
  report()
}

export function findHost(): FindHost | null {
  return hosts.findLast((h) => !hidden.has(h.scope))?.host ?? null
}

/** A find field has the focus. */
export function findFieldFocused(): boolean {
  return !!(document.activeElement as HTMLElement | null)?.closest('[data-find-bar]')
}

/**
 * ⌥⌘W (Close chat) and ⌥⌘L (the Artifacts layout) are menu accelerators, and Undo / Redo menu items: while a find
 * field has the focus they mean Whole word, Find in selection, and undo / redo of a replacement. Called first by
 * the handlers of those commands with what the key means there; true when find took it.
 */
export function forwardToFind(what: FindForward): boolean {
  if (!findFieldFocused()) return false
  const taken = findHost()?.forward?.(what) ?? false
  // The toggles' keys never fall through to closing a chat or switching the layout from a find field.
  return taken || what === 'whole-word' || what === 'in-selection'
}
