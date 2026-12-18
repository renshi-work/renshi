import type { ProviderStatus } from '../../features/agents/shared'
import type { SystemChecks } from '../../features/onboarding/shared'
import type { SystemCalls } from '../../shared/contracts/system'
import type { Handlers } from '../../shared/ipc-contract'
import { isWebUrl } from '../../shared/core/links'
import type { TelemetryScope } from '../../shared/core/telemetry'
import { checkUiEvent } from '../../shared/telemetry'
import { EDITOR_KEYS, type EditorKey } from '../../features/apps/shared'
import type { Track } from '../../shared/core/telemetry-events'

/** The app window's page, as the zoom and undo calls act on it (Electron's `WebContents`). */
export interface AppPage {
  getZoomLevel(): number
  setZoomLevel(level: number): void
  undo(): void
  redo(): void
}

/** What the `system` handlers need from the app. */
export interface SystemHandlersDeps {
  /** Every agent's status, read again. */
  providers(): Promise<ProviderStatus[]>
  checks(refresh: boolean): Promise<SystemChecks>
  /** The OS's open dialog over the app window; the path picked, null when cancelled. */
  pick(kind: 'file' | 'folder'): Promise<string | null>
  /** Whether these bytes are an image the OS can read. */
  isImage(png: Uint8Array): boolean
  writeImage(png: Uint8Array): Promise<void>
  readClipboardText(): Promise<string>
  /** Opens a link in the default browser (Electron's `shell.openExternal`). */
  openExternal(url: string): Promise<void>
  /** The app window's page (calls come only from it). */
  appPage(): AppPage | null
  setFindAvailable(available: boolean): void
  setSaveAvailable(available: boolean): void
  setEditorKeys(keys: EditorKey[]): void
  /** What holds the window while files have unsaved edits (shell/leaving.ts); null without a window. */
  leaving(): { setUnsaved(unsaved: boolean): void; heard(id: number): void; answer(id: number, may: boolean): void } | null
  track: Track
  /** What this build sends to the Renshi team (`telemetryScope`). */
  telemetry(): TelemetryScope
  /** Keeps a window error in the app log (main/telemetry/app-log.ts). */
  logError(message: string): void
}

/** Main's side of `window.api.system`. */
export function systemHandlers(deps: SystemHandlersDeps): Handlers<SystemCalls> {
  return {
    providers: () => deps.providers(),
    checks: (refresh) => deps.checks(refresh === true),
    pickFolder: () => deps.pick('folder'),
    pickFile: () => deps.pick('file'),
    async copyImage(png) {
      if (!deps.isImage(png)) throw new Error('That image could not be copied.')
      await deps.writeImage(png)
    },
    clipboardText: () => deps.readClipboardText(),
    async openExternal(url) {
      if (!isWebUrl(url)) throw new Error('Only web links can be opened.')
      return deps.openExternal(url)
    },
    zoomApp(direction) {
      const page = deps.appPage()
      if (!page) return
      page.setZoomLevel(direction === 'reset' ? 0 : page.getZoomLevel() + (direction === 'in' ? 0.5 : -0.5))
    },
    editHistory(action) {
      const page = deps.appPage()
      if (action === 'undo') page?.undo()
      else page?.redo()
    },
    setFindAvailable: (available) => deps.setFindAvailable(available),
    setSaveAvailable: (available) => deps.setSaveAvailable(available),
    // Only the keys there are, each once.
    setEditorKeys: (keys) => deps.setEditorKeys(Array.isArray(keys) ? EDITOR_KEYS.filter((key) => keys.includes(key)) : []),
    setUnsaved: (unsaved) => deps.leaving()?.setUnsaved(unsaved === true),
    leavingHeard: (id) => deps.leaving()?.heard(id),
    leavingAnswer: (id, may) => deps.leaving()?.answer(id, may === true),
    track(event) {
      const checked = checkUiEvent(event)
      // Checked at run time against UI_EVENTS (it comes from the renderer): one of the interface's events, with values it allows.
      if (checked) (deps.track as (event: string, properties: object) => void)(checked.event, checked.properties)
    },
    telemetry: async () => deps.telemetry(),
    logError(message) {
      if (typeof message === 'string' && message) deps.logError(message)
    }
  }
}
