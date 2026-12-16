import { useState } from 'react'

/** The name the Artifacts tab gave it first: kept, as saved choices must survive. */
const COMMENTS_OPEN = 'renshi:artifact-comments'

/** Whether the Comments side panel is open, remembered across sessions, tabs and files. */
export function useCommentsPanel(): { shown: boolean; toggle: () => void } {
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem(COMMENTS_OPEN) === 'true'
    } catch {
      return false
    }
  })
  const toggle = () => {
    setShown(!shown)
    try {
      localStorage.setItem(COMMENTS_OPEN, String(!shown))
    } catch {
      /* storage unavailable */
    }
  }
  return { shown, toggle }
}
