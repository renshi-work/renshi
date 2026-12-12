/** The vQA import feature's shared side: its types, the screen's words and its IPC contract (see ../CLAUDE.md). */
import { defineContract } from '../../../shared/ipc-contract'
import type { BringOverResult, FirstLaunch, UnreadableKeys } from './types'

export type * from './types'
export { bringOverLine, keysCount, leftLine } from './lines'

/** What the renderer asks of main about the keys and the app vQA left behind: `window.api.vqaImport`. */
export interface VqaImportCalls {
  /** What the first launch after the rename has to do (the same answer all launch long, until `finish`). */
  firstLaunch(): Promise<FirstLaunch>
  /** Reads vQA's keychain item (macOS asks the user) and saves every key it decrypts again for Renshi. */
  bringOver(): Promise<BringOverResult>
  /** Moves the old vQA app to the Trash (macOS) or runs its uninstaller silently (Windows); false when that failed. */
  removeOldApp(): Promise<boolean>
  /** The screen was closed: it does not show again. */
  finish(): Promise<void>
  /** The saved keys Renshi cannot decrypt, for Settings' "Enter again". */
  unreadable(): Promise<UnreadableKeys>
}

export interface VqaImportEvents {
  /** A key was saved, brought over or removed: the unreadable keys now. */
  changed: { keys: UnreadableKeys }
}

export const vqaImportContract = defineContract<VqaImportCalls, VqaImportEvents>('vqaImport', {
  calls: { firstLaunch: 'invoke', bringOver: 'invoke', removeOldApp: 'invoke', finish: 'invoke', unreadable: 'invoke' },
  events: { changed: true }
})
