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
