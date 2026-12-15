import { useSyncExternalStore } from 'react'
import { useOverlayOpen } from '@/hooks/use-overlay-open'
import { KEY_HINT_DELAY_MS, KEY_HINTS_IDLE, keyHintsStep, type KeyHintsEvent, type KeyHintsState } from '@/lib/key-hints'
import { isMac } from '@/lib/platform'

// One set of window listeners for every reader, added with the first and removed after the last (`lib/key-hints.ts`).
let state: KeyHintsState = KEY_HINTS_IDLE
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function send(event: KeyHintsEvent) {
  const before = state
  state = keyHintsStep(state, event, isMac)
  if (before.phase !== 'pending' && state.phase === 'pending') timer = setTimeout(() => send({ type: 'timer' }), KEY_HINT_DELAY_MS)
  if (before.phase === 'pending' && state.phase !== 'pending') clearTimeout(timer)
  if ((before.phase === 'shown') !== (state.phase === 'shown')) listeners.forEach((l) => l())
}

const onKeyDown = (e: KeyboardEvent) => send({ type: 'keydown', key: e.key, repeat: e.repeat, metaKey: e.metaKey, ctrlKey: e.ctrlKey })
const onKeyUp = (e: KeyboardEvent) => send({ type: 'keyup', key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey })
const onPointer = (e: PointerEvent) => send({ type: 'pointer', metaKey: e.metaKey, ctrlKey: e.ctrlKey })
const onBlur = () => send({ type: 'blur' })
const onVisibility = () => document.hidden && onBlur()

function subscribe(onChange: () => void) {
  if (!listeners.size) {
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisibility)
  }
  listeners.add(onChange)
  return () => {
    listeners.delete(onChange)
    if (listeners.size) return
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('pointerdown', onPointer, true)
    window.removeEventListener('blur', onBlur)
    document.removeEventListener('visibilitychange', onVisibility)
    send({ type: 'blur' })
  }
}

/** True while ⌘ (Ctrl off macOS) has been held alone for `KEY_HINT_DELAY_MS` and no dialog, menu or palette is open. */
export function useKeyHints(): boolean {
  const shown = useSyncExternalStore(subscribe, () => state.phase === 'shown')
  const overlay = useOverlayOpen()
  return shown && !overlay
}
