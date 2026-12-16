import { defineContract } from '../../../shared/ipc-contract'
import type { OpenInApp } from './types'

export type * from './types'

/** Finder (the OS file manager elsewhere); always available. */
export const FINDER_APP_ID = 'finder'

/**
 * The app "Open in" uses without asking: the last one used while it is still installed,
 * else the first editor, else Finder.
 */
export function preferredOpenInApp(apps: OpenInApp[], preferred: string): OpenInApp | undefined {
  return apps.find((a) => a.id === preferred) ?? apps.find((a) => a.kind === 'editor') ?? apps[0]
}

/** What the renderer asks of main about opening a session's folder in another app: `window.api.openIn`. */
export interface OpenInCalls {
  /** Installed apps a session folder can be opened in, the file manager first (detected once per launch). */
  apps(): Promise<OpenInApp[]>
  /** Opens the session's folder (its worktree) in `appId` and remembers it; without one, in the preferred app. */
  open(sessionId: string, appId?: string): Promise<void>
  /** Opens a file or folder of the session's folder (`path` relative to it, "/"-separated) in `appId`; the app "Open in" uses without asking stays. */
  openPath(sessionId: string, path: string, appId: string): Promise<void>
}

export const openInContract = defineContract<OpenInCalls>('openIn', {
  calls: { apps: 'invoke', open: 'invoke', openPath: 'invoke' }
})
