/**
 * Review from the browser's full screen asks a chat's question card for the keyboard (`focusKey`, bumped for the chat
 * reviewed, 0 for the others). The ask waits until that chat is shown; another chat's Review (its key back to 0) drops
 * it, so a chat shown later never takes the keyboard from an old Review.
 */
export interface AskFocus {
  /** The last key seen. */
  key: number
  /** A Review is waiting for the card to be on screen. */
  pending: boolean
}

export function askFocusAfter(state: AskFocus, key: number): AskFocus {
  if (key === state.key) return state
  return { key, pending: key !== 0 }
}

/**
 * The chat is looked at: a waiting ask is used once its chat is shown, and dropped there when no question waits (it
 * was answered or withdrawn meanwhile), so a later question never takes the keyboard on its own.
 */
export function askFocusTake(state: AskFocus, { active, request }: { active: boolean; request: boolean }): { state: AskFocus; focus: boolean } {
  if (!state.pending || !active) return { state, focus: false }
  return { state: { ...state, pending: false }, focus: request }
}
