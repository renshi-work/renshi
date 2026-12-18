import type { ProviderStatus } from '../../features/agents/shared'
import type { ZoomDirection } from '../../features/browsers/shared'
import type { SystemChecks } from '../core/system'
import type { TelemetryScope, UiEvent } from '../core/telemetry'
import type { AppCommand } from '../core/commands'
import type { EditorKey } from '../../features/apps/shared'
import { defineContract } from '../ipc-contract'

/** The computer and the app window: `window.api.system` (agents' status, startup checks, dialogs, clipboard, links, zoom). */
export interface SystemCalls {
  /** Every agent's status, read again. */
  providers(): Promise<ProviderStatus[]>
  /** Checks git and the agents. `refresh` re-reads the PATH and the agents' status first (a tool may have been installed since). */
  checks(refresh?: boolean): Promise<SystemChecks>
  /** The OS's folder picker (a folder may be created there); null when cancelled. */
  pickFolder(): Promise<string | null>
  /** The OS's file picker, opening on /usr/local/bin (an executable's path); null when cancelled. */
  pickFile(): Promise<string | null>
  /** Puts a PNG on the clipboard. */
  copyImage(png: Uint8Array): Promise<void>
  /** The clipboard's plain text (paste as plain text). */
  clipboardText(): Promise<string>
  /** Opens a web link in the computer's default browser (only http and https). */
  openExternal(url: string): Promise<void>
  /** The app window's own zoom (View › Zoom with focus outside a page). */
  zoomApp(direction: ZoomDirection): void
  /** The native undo / redo of the focused field of the app window (Edit › Undo when nothing of ours took it). */
  editHistory(action: 'undo' | 'redo'): void
  /** Whether a find target other than a browser is on screen (a document, Notes, Settings' search): the menu's find items follow it. */
  setFindAvailable(available: boolean): void
  /** Whether a file saved by hand is on screen: File › Save, and its key, follow it. */
  setSaveAvailable(available: boolean): void
  /**
   * The menu keys the app page with the focus claims (none: `[]`): their items hide, so ⌘B and ⌘J reach the page (a mail
   * editor's bold, Ask agent). Sent by `features/apps` while one of its frames claims them.
   */
  setEditorKeys(keys: EditorKey[]): void
  /** Whether files have unsaved edits: main then asks (`leaving`) before the window closes, the app quits or restarts. */
  setUnsaved(unsaved: boolean): void
  /** The page has the question `leaving` put, and shows it. */
  leavingHeard(id: number): void
  /** Its answer, once everything is saved or dropped (true), or the user stays. */
  leavingAnswer(id: number, may: boolean): void
  /** A usage event from the interface (onboarding, setup); main sends only the names and values `UiEvent` allows. */
  track(event: UiEvent): Promise<void>
  /** What this build sends to the Renshi team (the onboarding line and Settings → General's row say it). */
  telemetry(): Promise<TelemetryScope>
  /** An error the window caught (React's, an error boundary's), kept in main's app log: never sent by itself. */
  logError(message: string): void
}

export interface SystemEvents {
  /** Main looked at the agents again by itself (one could not start): their statuses now. */
  providers: { providers: ProviderStatus[] }
  /** A menu item, shortcut or banner the renderer acts on (find, zoom, undo, open a session or a notification…). */
  command: { command: AppCommand }
  /** The window is about to go, with files that have unsaved edits: answered with `leavingHeard`, then `leavingAnswer`. */
  leaving: { id: number }
}

export const systemContract = defineContract<SystemCalls, SystemEvents>('system', {
  calls: {
    providers: 'invoke',
    checks: 'invoke',
    pickFolder: 'invoke',
    pickFile: 'invoke',
    copyImage: 'invoke',
    clipboardText: 'invoke',
    openExternal: 'invoke',
    zoomApp: 'send',
    editHistory: 'send',
    setFindAvailable: 'send',
    setSaveAvailable: 'send',
    setEditorKeys: 'send',
    setUnsaved: 'send',
    leavingHeard: 'send',
    leavingAnswer: 'send',
    track: 'invoke',
    telemetry: 'invoke',
    logError: 'send'
  },
  events: { command: true, leaving: true, providers: true }
})
