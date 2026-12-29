import type { AppCommand } from '../../../shared/core/commands'
import type { DictationSettings } from '../shared'

export type ShortcutMode = DictationSettings['shortcutMode']
export type DictateCommand = Extract<AppCommand, { type: 'dictate' }>

/** In Auto, a press held at least this long was hold-to-talk: its release finishes. A shorter one toggled. */
export const HOLD_MS = 300

/**
 * What the dictate key does (`SHORTCUTS.dictate`, main's `createDictationKeys`), by Settings → Voice's shortcut mode:
 * - `tap`: each press starts or finishes;
 * - `hold`: listens while held, the release finishes;
 * - in every mode, a press while listening finishes (as ✓ does): a dictation the mic or the menu started, say;
 * - `auto` (default, as in T3 Code): a press starts, and the next finishes; a press held `HOLD_MS` or longer finishes
 *   at its release.
 * The menu's item and the palette send `toggle`. `on`: dictation is listening (or opening).
 */
export function createPressReader() {
  // The press that started the dictation: its release may finish it (hold).
  let started = false
  return (mode: ShortcutMode, command: Pick<DictateCommand, 'press' | 'heldMs'>, on: boolean): 'start' | 'finish' | null => {
    const { press } = command
    if (press === 'toggle') {
      started = false
      return on ? 'finish' : 'start'
    }
    if (press === 'down') {
      if (on) {
        started = false
        return 'finish'
      }
      started = true
      return 'start'
    }
    // The release.
    const wasStart = started
    started = false
    if (!on || !wasStart) return null
    if (mode === 'hold') return 'finish'
    if (mode === 'auto' && (command.heldMs ?? 0) >= HOLD_MS) return 'finish'
    return null
  }
}
