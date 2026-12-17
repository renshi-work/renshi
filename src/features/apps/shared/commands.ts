/**
 * A page's commands (`useCommands`, SDK 1.3) as they cross from its frame to Renshi: everything but the `run`, which
 * stays in the frame. And the grammar of their keys, which both sides read.
 *
 * A key is one key, with shift or not, or two in a row: "e", "shift+u", "#", "?", "enter", "g i". Letters are written
 * in lower case; a character that is not a letter ("#", "?", "/", "1") is the character typed, shift included. Never
 * mod, ctrl or alt: those are Renshi's, and a key naming one is no key.
 */

/** A command as Renshi holds it: the page keeps its `run`. */
export interface DeclaredCommand {
  id: string
  label: string
  /** A lucide icon's name ("reply-all"). */
  icon?: string
  /** Its keys in the grammar above, already checked (`commandKeys`). */
  keys?: string[]
}

export interface DeclaredGroup {
  title: string
  commands: DeclaredCommand[]
}

/** The longest a sequence waits for its second key. */
export const SEQUENCE_MS = 1000

/** At most this many keys per command. */
const MAX_KEYS = 4

/** The named keys a command may have, by the name written, and `KeyboardEvent.key`'s for each. */
const NAMED: Record<string, string> = {
  enter: 'Enter',
  esc: 'Escape',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  space: ' ',
  backspace: 'Backspace',
  delete: 'Delete',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown'
}
/** Other names a key may be written with. */
const ALIASES: Record<string, string> = { return: 'enter', escape: 'esc', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', del: 'delete' }
const EVENT_NAMES = new Map(Object.entries(NAMED).map(([name, key]) => [key, name]))
const MODIFIERS = new Set(['mod', 'cmd', 'command', 'meta', 'ctrl', 'control', 'alt', 'option', 'opt'])

const isLetter = (char: string) => char.toLowerCase() !== char.toUpperCase()

/** One step of a key ("shift+u"), checked and written the one way; null when it is none. */
function parseStep(step: string): string | null {
  if (step === '+') return '+'
  const parts = step.split('+')
  const base = parts.pop() ?? ''
  const mods = parts.map((m) => m.toLowerCase())
  if (mods.some((m) => MODIFIERS.has(m)) || mods.some((m) => m !== 'shift') || mods.length > 1) return null
  const shift = mods.length === 1
  const named = ALIASES[base.toLowerCase()] ?? base.toLowerCase()
  if (base.length > 1) return named in NAMED ? `${shift ? 'shift+' : ''}${named}` : null
  if (!base.trim()) return null
  // A character that is not a letter is what shift typed already: "shift+/" is "?".
  if (!isLetter(base)) return shift ? null : base
  return `${shift ? 'shift+' : ''}${base.toLowerCase()}`
}

/** A key as written by the app, checked: "Shift+U" → "shift+u", "g  i" → "g i"; null for a key it may not have. */
export function parseCommandKey(text: string): string | null {
  const steps = text.trim().split(/\s+/)
  if (!steps[0] || steps.length > 2) return null
  const parsed = steps.map(parseStep)
  return parsed.every((s): s is string => s !== null) ? parsed.join(' ') : null
}

/** A command's keys as the app gave them (one or several), checked and without repeats. */
export function commandKeys(keys: string | readonly string[] | undefined): string[] {
  const list = keys === undefined ? [] : typeof keys === 'string' ? [keys] : keys
  return [...new Set(list.flatMap((k) => (typeof k === 'string' ? (parseCommandKey(k) ?? []) : [])))].slice(0, MAX_KEYS)
}

/** What a keydown reads of its event. */
export type KeyPress = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'>

/** A key pressed as a step of the grammar ("shift+u", "#", "enter"); null for one no command has (with ⌘, Ctrl or Alt, Tab, Shift alone). */
export function pressedStep(e: KeyPress): string | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null
  const named = EVENT_NAMES.get(e.key)
  if (named) return `${e.shiftKey ? 'shift+' : ''}${named}`
  if ([...e.key].length !== 1) return null
  if (!isLetter(e.key)) return e.key
  return `${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`
}
