import type { Handlers } from '../../../shared/ipc-contract'
import type { FindingsCalls } from '../shared'
import { reportFileName } from './report'
import type { SessionFindings } from './session-findings'
import type { Track } from '../../../shared/core/telemetry-events'

/** What the IPC handlers need from the app. */
export interface FindingsHandlersDeps {
  /** The findings of an open session and its project folder (throws when it is not open). */
  session(sessionId: string): { findings: SessionFindings; project: string }
  /** Asks where to save the report, proposing `name` (Electron's save dialog); null when cancelled. */
  saveAs(name: string): Promise<string | null>
  writeFile(path: string, content: string): void
  /** Shows a file in the file manager (Electron's `shell.showItemInFolder`). */
  showInFolder(path: string): void
  track: Track
}

/** Main's side of `window.api.findings`. */
export function findingsHandlers(deps: FindingsHandlersDeps): Handlers<FindingsCalls> {
  return {
    async exportReport(sessionId) {
      deps.track('report_exported')
      const { findings, project } = deps.session(sessionId)
      const path = await deps.saveAs(reportFileName(project))
      if (!path) return null
      deps.writeFile(path, findings.report())
      // No findings panel shows where it went; reveal the file instead.
      deps.showInFolder(path)
      return path
    }
  }
}
