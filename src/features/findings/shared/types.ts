/**
 * The findings feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ChatId } from '../../../shared/core/ids'

export interface FindingCounts {
  passed: number
  failed: number
  blocked: number
  bugs: number
}

export type Severity = 'critical' | 'high' | 'medium' | 'low'

export type CheckStatus = 'pass' | 'fail' | 'blocked'

export interface Finding {
  id: string
  type: 'check' | 'bug'
  title: string
  /** Checks only. */
  status?: CheckStatus
  /** Bugs only. */
  severity?: Severity
  details?: string
  steps?: string[]
  expected?: string
  actual?: string
  url?: string
  /**
   * The JPEG captured when the bug was reported: its file name in the session's own folder (`userData/sessions/<id>/
   * findings/`), not the session file, which is rewritten at every change.
   */
  screenshotFile?: string
  ts: number
  /** The chat whose agent recorded it. */
  chatId?: ChatId
}
