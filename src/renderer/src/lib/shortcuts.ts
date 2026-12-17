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
  backspace: '⌫',
  delete: '⌦',
  space: 'Space',
  home: 'Home',
  end: 'End'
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
  backspace: 'Backspace',
  delete: 'Delete',
  space: 'Space',
  home: 'Home',
  end: 'End'
}

/**
 * A shortcut's steps: one, or two pressed in a row ("g i", an app's command's keys). Each step is keys joined by `+`
 * ("mod+shift+e"; "+" alone is the plus key).
 */
export const shortcutSteps = (shortcut: string): string[] => shortcut.trim().split(/\s+/)
const stepKeys = (step: string): string[] => (step === '+' ? ['+'] : step.split('+'))

/**
 * Display form of a menu accelerator (see src/main/shell/menu.ts):
 * "mod+shift+e" -> "⇧⌘E" on macOS, "Ctrl+Shift+E" elsewhere; a sequence "g i" -> "G then I".
 */
export function shortcutLabel(shortcut: string): string {
  return shortcutSteps(shortcut).map(stepLabel).join(' then ')
}

/** One step's keys as drawn: "⇧U" on macOS, "Shift+U" elsewhere. */
export function stepLabel(step: string): string {
  const keys = stepKeys(step).map((k) => (isMac ? MAC : OTHER)[k] ?? k.toUpperCase())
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
  backspace: 'Backspace',
  delete: 'Delete',
  space: 'Space',
  home: 'Home',
  end: 'End'
}

/**
 * `aria-keyshortcuts` form of a shortcut, for a control that shows its keys as text hidden from screen readers
 * (`ButtonShortcut`): "mod+enter" -> "Meta+Enter" on macOS, "Control+Enter" elsewhere. A sequence has none: a space
 * there separates alternatives.
 */
export function ariaShortcut(shortcut: string): string {
  const steps = shortcutSteps(shortcut)
  if (steps.length > 1) return ''
  return stepKeys(steps[0])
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
  delete: 'Delete',
  space: 'Space',
  home: 'Home',
  end: 'End',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  '?': 'Question mark',
  '#': 'Number sign',
  '!': 'Exclamation mark'
}

/** A shortcut in words, for a screen reader where its keys are drawn: "mod+." -> "Command Period" on macOS, "g i" -> "G then I". */
export const spokenShortcut = (shortcut: string): string =>
  shortcutSteps(shortcut)
    .map((step) =>
      stepKeys(step)
        .map((k) => SPOKEN[k] ?? k.toUpperCase())
        .join(' ')
    )
    .join(' then ')
