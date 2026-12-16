import type { Handlers } from '../../../shared/ipc-contract'
import { insideFolder } from '../../files/main'
import { preferredOpenInApp, type OpenInApp, type OpenInCalls } from '../shared'

/** What the IPC handlers need from the app. */
export interface OpenInHandlersDeps {
  /** The installed apps (`openInApps`). */
  apps(): Promise<OpenInApp[]>
  /** Opens a folder or a file in an app (`openIn`). */
  open(path: string, appId: string): Promise<void>
  /** The folder an open session works in (throws when it is not open). */
  cwd(sessionId: string): string
  /** The app picked last (`Settings.openInApp`). */
  preferred(): string
  /** Remembers the app picked (`Settings.openInApp`, through the settings actions). */
  remember(appId: string): void
}

/** Main's side of `window.api.openIn`. */
export function openInHandlers(deps: OpenInHandlersDeps): Handlers<OpenInCalls> {
  return {
    apps: () => deps.apps(),
    async open(sessionId, appId) {
      const target = appId ?? preferredOpenInApp(await deps.apps(), deps.preferred())?.id
      if (!target) return
      await deps.open(deps.cwd(sessionId), target)
      if (appId && appId !== deps.preferred()) deps.remember(appId)
    },
    openPath: async (sessionId, path, appId) => deps.open(insideFolder(deps.cwd(sessionId), path), appId)
  }
}
