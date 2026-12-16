import { defineContract } from '../../../shared/ipc-contract'
import type { UpdateState } from './types'

export type * from './types'

/** What the renderer asks of main about the app's own updates: `window.api.updates`. */
export interface UpdatesCalls {
  /** Where the update stands now. */
  get(): Promise<UpdateState>
  /** Checks now (Settings → General); a download in progress or a ready update is left as it is. Resolves with the state after the check. */
  check(): Promise<UpdateState>
  /** Quits, installs the downloaded update and relaunches; does nothing until one is `ready`. False when the user stays (unsaved files, or the password dialog closed); rejects when it could not be installed. */
  install(): Promise<boolean>
}

export interface UpdatesEvents {
  /** The update state changed (checking, downloading, ready, an error…). */
  changed: { update: UpdateState }
}

export const updatesContract = defineContract<UpdatesCalls, UpdatesEvents>('updates', {
  calls: { get: 'invoke', check: 'invoke', install: 'invoke' },
  events: { changed: true }
})
