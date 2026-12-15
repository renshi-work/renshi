import { isMac } from '@/lib/platform'

const MAC: Record<string, string> = {
  mod: '⌘',
  ctrl: '⌃',
  shift: '⇧',
  alt: '⌥',
  tab: '⇥',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  pageup: '⇞',
  pagedown: '⇟',
  enter: '↵',
  esc: 'Esc',
  backspace: '⌫'
}
const OTHER: Record<string, string> = {
  mod: 'Ctrl',
  ctrl: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  tab: 'Tab',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  pageup: 'PgUp',
  pagedown: 'PgDn',
  enter: 'Enter',
  esc: 'Esc',
  backspace: 'Backspace'
}

/**
 * Display form of a menu accelerator (see src/main/shell/menu.ts):
 * "mod+shift+e" -> "⇧⌘E" on macOS, "Ctrl+Shift+E" elsewhere.
 */
export function shortcutLabel(shortcut: string): string {
  const keys = shortcut.split('+').map((k) => (isMac ? MAC : OTHER)[k] ?? k.toUpperCase())
  if (!isMac) return keys.join('+')
  // macOS lists modifiers in the order ⌃⌥⇧⌘.
  const order = ['⌃', '⌥', '⇧', '⌘']
  const mods = keys.filter((k) => order.includes(k)).sort((a, b) => order.indexOf(a) - order.indexOf(b))
  return [...mods, ...keys.filter((k) => !order.includes(k))].join('')
}

const ARIA: Record<string, string> = {
  mod: isMac ? 'Meta' : 'Control',
  ctrl: 'Control',
  shift: 'Shift',
  alt: 'Alt',
  tab: 'Tab',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  enter: 'Enter',
  esc: 'Escape',
  backspace: 'Backspace'
}

/**
 * `aria-keyshortcuts` form of a shortcut, for a control that shows its keys as text hidden from screen readers
 * (`ButtonShortcut`): "mod+enter" -> "Meta+Enter" on macOS, "Control+Enter" elsewhere.
 */
export function ariaShortcut(shortcut: string): string {
  return shortcut
    .split('+')
    .map((k) => ARIA[k] ?? k.toUpperCase())
    .join('+')
}

const SPOKEN: Record<string, string> = {
  mod: isMac ? 'Command' : 'Control',
  ctrl: 'Control',
  shift: 'Shift',
  alt: isMac ? 'Option' : 'Alt',
  tab: 'Tab',
  up: 'Up arrow',
  down: 'Down arrow',
  left: 'Left arrow',
  right: 'Right arrow',
  pageup: 'Page up',
  pagedown: 'Page down',
  enter: 'Enter',
  esc: 'Escape',
  backspace: 'Backspace',
  ',': 'Comma',
  '.': 'Period'
}

/** A shortcut in words, for a screen reader where its keys are drawn: "mod+." -> "Command Period" on macOS. */
export const spokenShortcut = (shortcut: string): string =>
  shortcut
    .split('+')
    .map((k) => SPOKEN[k] ?? k.toUpperCase())
    .join(' ')
