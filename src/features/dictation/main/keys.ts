import type { AppCommand } from '../../../shared/core/commands'

/** What this reads of Electron's `Input` (`before-input-event`). */
export interface KeyInput {
  type: string
  key: string
  /** The physical key (`KeyD`), whatever the layout types; may be missing. */
  code?: string
  isAutoRepeat: boolean
  meta: boolean
  control: boolean
  alt: boolean
  shift: boolean
}

type DictateCommand = Extract<AppCommand, { type: 'dictate' }>

/** A menu toggle this soon after a press of the key comes from the key. */
const JUST_PRESSED_MS = 500

/** The modifier keys' names in `Input.key`, by the flag they set. */
const MODIFIER_KEYS = { meta: 'Meta', control: 'Control', alt: 'Alt', shift: 'Shift' } as const
type Modifier = keyof typeof MODIFIER_KEYS

/** The physical key of a letter or digit (`d` → `KeyD`, `1` → `Digit1`), else undefined. */
const codeOf = (key: string) => (/^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : undefined)

/** "mod+shift+d" → the flags it needs and its key, on this platform (`mod` is ⌘ on macOS, Ctrl elsewhere). */
function parse(keys: string, mac: boolean): { modifiers: Record<Modifier, boolean>; key: string } {
  const modifiers: Record<Modifier, boolean> = { meta: false, control: false, alt: false, shift: false }
  let key = ''
  for (const part of keys.toLowerCase().split('+')) {
    if (part === 'mod') modifiers[mac ? 'meta' : 'control'] = true
    else if (part === 'ctrl') modifiers.control = true
    else if (part === 'alt' || part === 'shift' || part === 'meta') modifiers[part] = true
    else key = part
  }
  return { modifiers, key }
}

/**
 * The dictate key (`SHORTCUTS.dictate`) pressed and released, wherever the keyboard is: the window's document, a frame
 * in it, a browser's page. A menu accelerator only hears the press; hold-to-talk needs the release, so main watches every
 * contents' `before-input-event` and calls `input`: true when the key is the dictate key's. The caller only listens:
 * Chromium drops the release of a key whose press was prevented, and the Chat › Dictate item does not act on the key
 * (`justPressed`). It sends `{ type: 'dictate', press: 'down' }` once per press (the key's repeats are not presses), then
 * `up` with how long it was held: at the letter's release, or a modifier's (a release that never came for the letter),
 * or when the window loses the focus (`blur`). The renderer reads them by Settings → Voice's
 * shortcut mode (features/dictation/renderer `createPressReader`). The key is matched by its physical key (`code`), so
 * a Cyrillic or Greek layout has it too; by the character typed when `code` is missing. A second press while one is
 * open (⌘⇧ held, D tapped again: its key-up never came) is a new `down`.
 */
export function createDictationKeys({ keys, mac, send, now = Date.now }: {
  keys: string
  mac: boolean
  send: (command: DictateCommand) => void
  now?: () => number
}) {
  const shortcut = parse(keys, mac)
  const code = codeOf(shortcut.key)
  let downAt: number | null = null

  /** When the last press went out, for `justPressed`. */
  let pressedAt = -Infinity

  const isKey = (input: KeyInput) => (code && input.code ? input.code === code : input.key.toLowerCase() === shortcut.key)
  const matches = (input: KeyInput) => isKey(input) && (Object.keys(MODIFIER_KEYS) as Modifier[]).every((m) => input[m] === shortcut.modifiers[m])
  const release = () => {
    if (downAt === null) return
    const heldMs = Math.max(0, now() - downAt)
    downAt = null
    send({ type: 'dictate', press: 'up', heldMs })
  }

  return {
    input(input: KeyInput): boolean {
      if (input.type === 'keyDown') {
        if (!matches(input)) return false
        // A repeat is the same press; a new press while one is open is one too (its release was never heard).
        if (!input.isAutoRepeat) {
          downAt = now()
          pressedAt = downAt
          send({ type: 'dictate', press: 'down' })
        }
        return true
      }
      if (input.type !== 'keyUp' || downAt === null) return false
      if (isKey(input)) {
        release()
        return true
      }
      // A modifier of the combination let go: the press is over. Its own key-up still reaches the page.
      if ((Object.keys(MODIFIER_KEYS) as Modifier[]).some((m) => shortcut.modifiers[m] && input.key === MODIFIER_KEYS[m])) release()
      return false
    },
    /** The window lost the focus while the key was down: its release will never come. */
    blur: release,
    /** A press went out just now: the menu item's key equivalent that follows it is the same press (macOS). */
    justPressed: () => now() - pressedAt < JUST_PRESSED_MS
  }
}
