/**
 * Hold ⌘ (Ctrl off macOS) to see the keys on the session cards (⌘1…⌘9).
 * A pure state machine, fed the window's key, pointer and focus events and the timer (`use-key-hints.ts` wires them).
 *
 * idle → pending: the trigger goes down (⌘ on macOS, Ctrl elsewhere), not a key repeat.
 * pending → shown: `KEY_HINT_DELAY_MS` later. Any other key than a modifier, a pointer press, a blur or the trigger's
 *   keyup cancels it first (a quick ⌘C never shows anything); Shift and Alt keep it.
 * shown → idle: the trigger's keyup, a blur, or any event saying the trigger is up (a menu accelerator or a focus
 *   change can swallow the keyup: the hints never stay stuck). Other keys keep them, so a digit can follow.
 */

/** Short enough to feel immediate; a fast ⌘C still comes before it ends. The badge has no fade, which would add to it. */
export const KEY_HINT_DELAY_MS = 100

export type KeyHintTrigger = 'Meta' | 'Control'

export type KeyHintsState = { phase: 'idle' } | { phase: 'pending' | 'shown'; trigger: KeyHintTrigger }

export type KeyHintsEvent =
  | { type: 'keydown'; key: string; repeat: boolean; metaKey: boolean; ctrlKey: boolean }
  | { type: 'keyup'; key: string; metaKey: boolean; ctrlKey: boolean }
  | { type: 'pointer'; metaKey: boolean; ctrlKey: boolean }
  | { type: 'blur' }
  | { type: 'timer' }

export const KEY_HINTS_IDLE: KeyHintsState = { phase: 'idle' }

const MODIFIERS = new Set(['Meta', 'Control', 'Shift', 'Alt', 'AltGraph'])

/** The key whose hold shows the hints: ⌘ on macOS, Ctrl elsewhere. */
export function isTrigger(key: string, mac: boolean): key is KeyHintTrigger {
  return key === (mac ? 'Meta' : 'Control')
}

function triggerDown(trigger: KeyHintTrigger, e: { metaKey: boolean; ctrlKey: boolean }): boolean {
  return trigger === 'Meta' ? e.metaKey : e.ctrlKey
}

export function keyHintsStep(state: KeyHintsState, event: KeyHintsEvent, mac: boolean): KeyHintsState {
  if (event.type === 'blur') return KEY_HINTS_IDLE
  if (state.phase === 'idle') {
    if (event.type === 'keydown' && !event.repeat && isTrigger(event.key, mac)) return { phase: 'pending', trigger: event.key }
    return state
  }
  if (event.type === 'timer') return state.phase === 'pending' ? { phase: 'shown', trigger: state.trigger } : state
  if (event.type === 'keyup' && event.key === state.trigger) return KEY_HINTS_IDLE
  if (!triggerDown(state.trigger, event)) return KEY_HINTS_IDLE
  if (state.phase === 'shown') return state
  // Pending: a press or any key but a modifier means a shortcut or a click, not a look at the keys.
  if (event.type === 'pointer') return KEY_HINTS_IDLE
  if (event.type === 'keydown' && !MODIFIERS.has(event.key)) return KEY_HINTS_IDLE
  return state
}
