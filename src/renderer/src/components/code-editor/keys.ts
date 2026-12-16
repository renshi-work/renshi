import {
  copyLineDown,
  copyLineUp,
  cursorDocEnd,
  cursorDocStart,
  cursorLineBoundaryLeft,
  cursorLineBoundaryRight,
  cursorMatchingBracket,
  indentLess,
  indentMore,
  moveLineDown,
  moveLineUp,
  redo,
  selectDocEnd,
  selectDocStart,
  selectLineBoundaryLeft,
  selectLineBoundaryRight,
  standardKeymap,
  toggleComment,
  undo
} from '@codemirror/commands'
import type { Command, KeyBinding } from '@codemirror/view'
import { SHORTCUTS } from '../../../../shared/core/shortcuts'
import { indentKeys } from './indentation'

/*
 * The editor's keys: the platform's own for text, and the few for code that people know. The app's shortcuts are menu
 * accelerators, and a key the editor takes never reaches the menu: an app shortcut is left out here, but for the keys
 * of the caret (below), as in every text field of the app.
 */

/** An empty file has no caret to move: its ⌘ arrows go to the app (⌘← / ⌘→ change chat). */
const inText =
  (command: Command): Command =>
  (view) => {
    if (view.state.doc.length === 0) return false
    command(view)
    return true
  }

/** macOS: the line's and the document's ends, also where the app has the same keys (⇧⌘↑ / ⇧⌘↓ are its turns). */
const CARET_KEYS: KeyBinding[] = [
  { mac: 'Cmd-ArrowLeft', run: inText(cursorLineBoundaryLeft), shift: inText(selectLineBoundaryLeft) },
  { mac: 'Cmd-ArrowRight', run: inText(cursorLineBoundaryRight), shift: inText(selectLineBoundaryRight) },
  { mac: 'Cmd-ArrowUp', run: inText(cursorDocStart), shift: inText(selectDocStart) },
  { mac: 'Cmd-ArrowDown', run: inText(cursorDocEnd), shift: inText(selectDocEnd) }
]

const CODE_KEYS: KeyBinding[] = [
  { key: 'Alt-ArrowUp', run: moveLineUp },
  { key: 'Alt-ArrowDown', run: moveLineDown },
  { key: 'Shift-Alt-ArrowUp', run: copyLineUp },
  { key: 'Shift-Alt-ArrowDown', run: copyLineDown },
  { key: 'Mod-[', run: indentLess },
  { key: 'Mod-]', run: indentMore },
  { key: 'Mod-/', run: toggleComment },
  { key: 'Shift-Mod-\\', run: cursorMatchingBracket },
  { key: 'Mod-z', run: undo, preventDefault: true },
  { key: 'Mod-y', mac: 'Mod-Shift-z', run: redo, preventDefault: true },
  { win: 'Ctrl-Shift-z', linux: 'Ctrl-Shift-z', run: redo, preventDefault: true }
]

const MODIFIERS: Record<string, string> = { cmd: 'meta', meta: 'meta', ctrl: 'ctrl', control: 'ctrl', alt: 'alt', shift: 'shift' }

/** "Shift-Mod-k" and "mod+shift+k" as the same words. */
function chord(keys: string, separator: '-' | '+', mac: boolean): string {
  const parts = keys.toLowerCase().split(separator)
  const key = parts.pop()!.replace(/^arrow/, '')
  return [...parts.map((p) => (p === 'mod' ? (mac ? 'meta' : 'ctrl') : MODIFIERS[p])).sort(), key].join(' ')
}

/** The key of a binding on a platform, as CodeMirror picks it. */
const keyOn = (binding: KeyBinding, platform: 'mac' | 'win' | 'linux') => binding[platform] ?? binding.key

/** The bindings without those of the app's `shortcuts` on this platform. */
export function withoutShortcuts(bindings: readonly KeyBinding[], shortcuts: readonly string[], platform: 'mac' | 'win' | 'linux'): KeyBinding[] {
  const mac = platform === 'mac'
  const taken = new Set(shortcuts.map((keys) => chord(keys, '+', mac)))
  return bindings.flatMap(({ shift, ...binding }) => {
    const key = keyOn(binding, platform)
    if (!key) return []
    const keepsShift = shift && !taken.has(chord(`Shift-${key}`, '-', mac))
    if (taken.has(chord(key, '-', mac))) return keepsShift ? [{ ...binding, run: undefined, shift }] : []
    return [keepsShift ? { ...binding, shift } : binding]
  })
}

const isCaretKey = (binding: KeyBinding) => CARET_KEYS.some((own) => own.mac === binding.mac && !binding.key)

/** Every key of the editor on a platform. */
export function editorKeys(platform: 'mac' | 'win' | 'linux', shortcuts: readonly string[] = Object.values(SHORTCUTS).map((s) => s.keys)): KeyBinding[] {
  return [
    ...CARET_KEYS,
    ...withoutShortcuts([...indentKeys, ...CODE_KEYS, ...standardKeymap.filter((b) => !isCaretKey(b))], shortcuts, platform)
  ]
}
