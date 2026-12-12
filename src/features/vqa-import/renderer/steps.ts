import { keysCount, type BringOverResult, type FirstLaunch, type LeftKey } from '../shared'

/** The title every step has unless it reports a bring-over. */
export const RENAMED = 'vQA is now Renshi'
/** macOS, before the bring-over: what the keys are (any kind, never counted or named) and why copy them. */
export const COPY_KEYS = 'Copy the API keys and secrets you saved in vQA so Renshi keeps working just like vQA did.'

/**
 * The first-launch screen's states: bring the keys over (macOS), the macOS prompt, its results,
 * the keys to enter again (no bring-over: Linux, or no keychain item), and the old app last.
 */
export type Step =
  | { kind: 'keys' }
  | { kind: 'waiting' }
  | { kind: 'brought'; brought: number }
  | { kind: 'failed'; left: LeftKey[] }
  | { kind: 'partial'; brought: number; left: LeftKey[] }
  | { kind: 'enter-again'; left: LeftKey[] }
  | { kind: 'old-app'; title: string; then: LeftKey | null }

/** The screen is over; `then` is the key whose Settings place opens next, if the user chose to enter keys. */
export type Closed = { kind: 'closed'; then: LeftKey | null }

export function firstStep(launch: FirstLaunch): Step {
  if (launch.canBringOver) return { kind: 'keys' }
  if (launch.keys > 0) return { kind: 'enter-again', left: launch.left }
  return { kind: 'old-app', title: RENAMED, then: null }
}

/** What "Copy to Renshi" came to: every key (straight on to the old app under that title, when it is there), some, or none. */
export function afterBringOver(result: BringOverResult, launch: FirstLaunch): Step {
  if (result.outcome === 'failed') return { kind: 'failed', left: result.left }
  if (result.outcome === 'partial') return { kind: 'partial', brought: result.brought, left: result.left }
  return launch.oldApp ? { kind: 'old-app', title: `${keysCount(result.brought)} copied`, then: null } : { kind: 'brought', brought: result.brought }
}

/** Leaving a step without removing anything: the old app's question comes last when vQA is still installed. */
export function leave(launch: FirstLaunch, from: Step, then: LeftKey | null): Step | Closed {
  if (from.kind !== 'old-app' && launch.oldApp) return { kind: 'old-app', title: RENAMED, then }
  return { kind: 'closed', then: from.kind === 'old-app' ? from.then : then }
}
