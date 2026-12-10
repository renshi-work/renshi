import { useState } from 'react'
import { errorMessage } from '@/lib/errors'

/** A branch action under way (Push, Create PR, Merge…) and the last one's error, with the way to run one. */
export interface BranchWork {
  busy: boolean
  error: string
  /** Runs an action, then reloads the branch and its pull request (`onChanged`). */
  act: (work: () => Promise<unknown>) => Promise<void>
}

/**
 * `BranchStatus`'s state, held by the session rather than by each chat's place line: switching chats in the middle of
 * a Push keeps the spinner. Kept per session, so another session never shows this one's spinner or error.
 */
export function useBranchWork(sessionId: string, onChanged: () => void): BranchWork {
  const [state, setState] = useState({ sessionId, busy: false, error: '' })
  const mine = state.sessionId === sessionId ? state : { sessionId, busy: false, error: '' }
  const act = async (work: () => Promise<unknown>) => {
    setState({ sessionId, busy: true, error: '' })
    try {
      await work()
      onChanged()
      setState((s) => (s.sessionId === sessionId ? { sessionId, busy: false, error: '' } : s))
    } catch (err) {
      setState((s) => (s.sessionId === sessionId ? { sessionId, busy: false, error: errorMessage(err) } : s))
    }
  }
  return { busy: mine.busy, error: mine.error, act }
}
