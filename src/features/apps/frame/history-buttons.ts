import { historyStep } from '../shared/frame'
import type { FramePort } from './port'

/**
 * The mouse's Back / Forward buttons over the page: their events stay in the frame, so it tells Renshi (`step`), which
 * moves the page as its row's Back / Forward do. Only the user's presses; Chromium's own handling of them is prevented.
 */
export function relayHistoryButtons(win: Window, port: Pick<FramePort, 'tell'>) {
  const swallow = (e: Event) => {
    const step = e.isTrusted ? historyStep((e as MouseEvent).button) : null
    if (step === null) return
    e.preventDefault()
    if (e.type === 'mouseup') port.tell('step', { step })
  }
  const types = ['mousedown', 'mouseup', 'auxclick'] as const
  for (const type of types) win.addEventListener(type, swallow, { capture: true })
  return () => {
    for (const type of types) win.removeEventListener(type, swallow, { capture: true })
  }
}
