import { isTextField, pressesOnEnter } from '@/chat/composer/ask-keys'
import { IS_MAC } from '../../../shared/core/platform'
import type { PageCommands } from './commands'
import type { FramePort } from './port'

const MODIFIERS = new Set(['Meta', 'Control', 'Alt', 'Shift'])

/**
 * Keys between the page and Renshi (docs/adr/0007). A page's window `keydown` handlers heard keys pressed anywhere in Renshi
 * when it ran in Renshi's frame (Linear's j/k after a click on its sidebar row): Renshi sends them, the frame dispatches them
 * on its body. A key the page leaves unprevented goes to Renshi (Esc leaves Settings), except while one of the page's
 * overlays is open, which takes its keys as it did. Relayed keys are untrusted on both sides: `isTrusted` is false. Renshi
 * takes a page's key only from the frame on screen the user put the focus in (`renderer/host/user-acts.ts`).
 *
 * The page's commands (`commands`, none in an embedded page) take their keys first, pressed in the page or relayed from
 * Renshi, once the page's own handlers left them: never typed in a field, nor while a menu or dialog of the page is open
 * (`holdsKeys`). A key a command took is prevented, so it is never relayed up.
 */
export function relayKeys(win: Window, port: FramePort, overlays: { open(): boolean; holdsKeys(): boolean }, commands?: PageCommands) {
  const overlayOpen = overlays.open
  /** The key is a command's: run, and prevented. */
  const command = (e: KeyboardEvent) => {
    if (!commands || e.defaultPrevented || overlays.holdsKeys()) return false
    const target = e.target instanceof Element ? e.target : null
    // Enter and Space press the focused button or link: theirs.
    if (target && (isTextField(target) || ((e.key === 'Enter' || e.key === ' ') && pressesOnEnter(target)))) return false
    if (!commands.press(e)) return false
    e.preventDefault()
    return true
  }
  win.addEventListener('keydown', (e) => {
    // The user's keys only: not Renshi's relayed below, nor one the page made up (dispatchEvent).
    if (!e.isTrusted || e.isComposing) return
    if (command(e)) return
    // After every listener of the page's: one added after this one may still prevent it.
    setTimeout(() => {
      if (e.defaultPrevented || overlayOpen()) return
      const { key, code, altKey, ctrlKey, metaKey, shiftKey, repeat } = e
      port.tell('key', { key, code, altKey, ctrlKey, metaKey, shiftKey, repeat, field: e.target instanceof Element && isTextField(e.target) })
    })
  })
  port.on('key', ({ type: _type, prevented, ...init }) => {
    const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
    if (prevented) event.preventDefault()
    win.document.body.dispatchEvent(event)
    command(event)
  })
  // Edit › Undo / Redo: the menu's keys (⌘Z, ⇧⌘Z; Ctrl+Z, Ctrl+Y) for the page's handlers, else the field's own undo.
  port.on('history', ({ action }) => {
    const redo = action === 'redo'
    const key = redo && !IS_MAC ? 'y' : 'z'
    const init = { key, code: `Key${key.toUpperCase()}`, metaKey: IS_MAC, ctrlKey: !IS_MAC, shiftKey: redo && IS_MAC }
    const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
    ;(win.document.activeElement ?? win.document.body).dispatchEvent(event)
    if (!event.defaultPrevented) port.tell('history', { action })
  })
}

/**
 * Pointer or keyboard, shared with Renshi (`lib/input-modality.ts`'s `<html data-pointer>`): focus rings show in the page
 * after a Tab from Renshi, and in Renshi after a Tab out of the page.
 */
export function shareModality(win: Window, port: FramePort, startPointer: boolean) {
  const root = win.document.documentElement
  let pointer = !startPointer
  const show = (next: boolean) => {
    if (next === pointer) return false
    pointer = next
    root.toggleAttribute('data-pointer', next)
    return true
  }
  show(startPointer)
  const mine = (next: boolean) => show(next) && port.tell('modality', { pointer: next })
  win.addEventListener('pointerdown', () => mine(true), true)
  win.addEventListener('keydown', (e) => !MODIFIERS.has(e.key) && e.isTrusted && mine(false), true)
  port.on('modality', ({ pointer: next }) => void show(next))
}
