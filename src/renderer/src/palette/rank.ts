import { isMac } from '@/lib/platform'
import { shortcutLabel } from '@/lib/shortcuts'

/** What a palette row is, in the order equal matches keep. */
const KINDS = ['command', 'session', 'chat', 'setting', 'artifact', 'project'] as const
export type RowKind = (typeof KINDS)[number]

/**
 * The part of the app a row belongs to; the focused one's rows come first at equal match. `app` is Renshi's own
 * (Notifications, the Marketplace…); `page`, the commands of the app's page on screen (`useCommands`).
 */
export type RowArea = 'chat' | 'app' | 'page' | 'sessions' | 'workspace' | 'terminal' | 'browser' | 'document' | 'session' | 'settings'

/** What ranking reads of a row. */
export interface Rankable {
  id: string
  kind: RowKind
  area?: RowArea
  label: string
  keywords?: string[]
  /** Its shortcut ("mod+shift+t"): its keys are searched by name ("tab", "ctrl", a letter) or as written (⌃⇥). */
  keys?: string
  /** A session waiting for the user. */
  waits?: boolean
}

const NAMES: Record<string, string[]> = {
  mod: isMac ? ['cmd', 'command'] : ['ctrl', 'control'],
  ctrl: ['ctrl', 'control'],
  shift: ['shift'],
  alt: isMac ? ['alt', 'option'] : ['alt'],
  up: ['up', 'arrow'],
  down: ['down', 'arrow'],
  left: ['left', 'arrow'],
  right: ['right', 'arrow'],
  pageup: ['pageup', 'pgup'],
  pagedown: ['pagedown', 'pgdn']
}
/** A shortcut's keys by name: each step's ("g i" is a sequence, an app command's). */
const keyNames = (keys: string) =>
  keys
    .trim()
    .split(/\s+/)
    .flatMap((step) => (step === '+' ? ['+'] : step.split('+')))
    .flatMap((k) => NAMES[k] ?? [k])

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** `query`'s letters in order in `text`, the first one starting a word ("cls" in "Close chat"). */
function lettersInOrder(text: string, query: string): boolean {
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== query[0] || (start > 0 && /[\p{L}\p{N}]/u.test(text[start - 1]))) continue
    let at = start
    for (const letter of query.slice(1)) {
      at = text.indexOf(letter, at + 1)
      if (at === -1) break
    }
    if (at !== -1) return true
  }
  return false
}

/** How well one word of the query matches: 5 a whole word or a key's name, 4 the start of a word or a letter key, 3 inside a word, 2 a keyword. */
function wordMatch(row: Rankable, label: string, word: string): number {
  const keys = row.keys ? keyNames(row.keys) : []
  if (words(label).includes(word) || (word.length > 1 && keys.includes(word))) return 5
  if (words(label).some((w) => w.startsWith(word)) || keys.includes(word)) return 4
  if (label.includes(word)) return 3
  if (row.keywords?.some((k) => words(k).some((w) => w.startsWith(word)))) return 2
  return 0
}

/** How well a row matches what is typed; 0: not at all. Every word must match; one word also by its letters in order (1). */
export function matchRow(row: Rankable, query: string): number {
  const typed = query.trim().toLowerCase()
  if (!typed) return 0
  const label = row.label.toLowerCase()
  if (label === typed || (row.keys && shortcutLabel(row.keys).toLowerCase() === typed)) return 6
  // "ctrl+tab" reads as its two keys.
  const parts = typed.split(/[\s+]+/).filter(Boolean)
  const match = parts.length ? Math.min(...parts.map((word) => wordMatch(row, label, word))) : 0
  if (match) return match
  return parts.length === 1 && typed.length > 1 && lettersInOrder(label, typed) ? 1 : 0
}

/**
 * The rows matching `query`, best first: how well the name matches, then what was picked lately (`recent`, latest
 * first), then what belongs to the focused part (`here`), then sessions that wait for the user, then the kind; what is
 * left keeps the order given. The same text gives the same order until a pick changes it.
 */
export function rankRows<R extends Rankable>(rows: R[], query: string, { recent, here }: { recent: readonly string[]; here: RowArea | null }): R[] {
  const place = new Map(recent.map((id, i) => [id, i]))
  const score = (row: R) => [
    -matchRow(row, query),
    place.get(row.id) ?? Infinity,
    here && row.area === here ? 0 : 1,
    row.waits ? 0 : 1,
    KINDS.indexOf(row.kind)
  ]
  return rows
    .map((row) => ({ row, score: score(row) }))
    .filter(({ score: [match] }) => match < 0)
    .sort((a, b) => {
      const at = a.score.findIndex((n, i) => n !== b.score[i])
      return at === -1 ? 0 : a.score[at] < b.score[at] ? -1 : 1
    })
    .map(({ row }) => row)
}
