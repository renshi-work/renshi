import { defineContract } from '../../../shared/ipc-contract'
import type { Finding } from './types'

export type * from './types'

/** What the renderer asks of main about a session's findings: `window.api.findings`. */
export interface FindingsCalls {
  /** Saves the session's findings as a markdown report where the user picks and shows it in the file manager; null when cancelled. */
  exportReport(sessionId: string): Promise<string | null>
}

export interface FindingsEvents {
  /** A chat's agent recorded a check or filed a bug (record_check / report_bug). */
  added: { sessionId: string; finding: Finding }
}

export const findingsContract = defineContract<FindingsCalls, FindingsEvents>('findings', {
  calls: { exportReport: 'invoke' },
  events: { added: true }
})
