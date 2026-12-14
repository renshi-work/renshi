import { historyStep } from '../../shared/frame'

interface Press {
  isTrusted: boolean
  button: number
  target: EventTarget | null
  currentTarget: EventTarget | null
}

/**
 * The mouse's Back (-1) / Forward (1) pressed over the page's place in Renshi (its row), else null. React bubbles a
 * portal's events along its tree: a press in the row's popover, menu or dialog is not over the place, so it is left alone.
 */
export function placeStep(e: Press): -1 | 1 | null {
  const step = e.isTrusted ? historyStep(e.button) : null
  if (step === null) return null
  const place = e.currentTarget as Node | null
  return place?.contains(e.target as Node | null) ? step : null
}
