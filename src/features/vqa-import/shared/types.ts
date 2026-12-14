import type { ProviderId } from '../../../shared/core/agents'

/** The system the first-launch screen speaks for: what can be done about keys and the old app differs. */
export type ImportSystem = 'mac' | 'windows' | 'linux'

/** A key Renshi cannot read, where Settings asks for it again: an agent's (Settings → Agents) or an app's (its page); `name` is whose. */
export type LeftKey = { kind: 'agent'; provider: ProviderId; name: string } | { kind: 'app'; holderId: string; name: string }

/**
 * What the first launch after the rename has to do, worked out once per launch (`firstLaunch`). `show` is false when
 * there is nothing to do, the screen was already shown, or the data folder is not vQA's (a throwaway one).
 */
export interface FirstLaunch {
  show: boolean
  system: ImportSystem
  /** The saved keys Renshi cannot decrypt (agents' and apps'). */
  keys: number
  /** Where each of them is entered again, the agents' first. */
  left: LeftKey[]
  /** macOS: vQA's keychain item is there, so the keys can be brought over (macOS asks the user first). */
  canBringOver: boolean
  /** The old vQA app is still installed (macOS: in Applications; Windows: its per-user install). */
  oldApp: boolean
}

/** How "Copy to Renshi" (the bring-over) went: every key, some (`left` names the rest), or none (denied, no keychain item, not vQA's keys). */
export interface BringOverResult {
  outcome: 'done' | 'partial' | 'failed'
  brought: number
  left: LeftKey[]
}

/**
 * The saved keys Renshi cannot decrypt, by store: agents' ids `provider:connection:field`, apps' `<holder id>:<NAME>`.
 * Settings shows them as "Enter again"; on macOS `canBringOver` offers "Copy from vQA" there too.
 */
export interface UnreadableKeys {
  agents: string[]
  apps: string[]
  canBringOver: boolean
}
