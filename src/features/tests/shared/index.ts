import { defineContract } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { Project } from '../../../shared/core/projects'
import type { TestBatch, TestCatalog } from './types'

export type * from './types'
export { isTestBatch, isTestCaseSelection, testBatchSharedKind, testCasesSharedKind } from './kind'
export { projectConfigs } from './configs'

/**
 * What the renderer asks of main about a project's Playwright tests: `window.api.tests`. `sessionId` is an open
 * session; `file` is relative to the batch's folder.
 */
export interface TestsCalls {
  /** Looks for Playwright again in a project's folder and its sessions' folders, and saves what it found. */
  detect(projectPath: string): Promise<Project>
  /** The test cases of the session's folder; listed again with `refresh` (or when none are cached). */
  list(sessionId: string, refresh?: boolean): Promise<TestCatalog>
  /** Runs the given cases (all of them when empty) as a new batch, shown in Test Results. */
  run(sessionId: string, caseIds: string[]): Promise<TestBatch>
  /** Stops the session's running batch. */
  stop(sessionId: string): Promise<void>
  /** Output of a batch's Playwright process so far (its last 512 KB). */
  log(sessionId: string, batchId: string): Promise<string>
  /** Opens a trace of a batch in Playwright's trace viewer. */
  openTrace(sessionId: string, batchId: string, file: string): Promise<void>
  /** Shows a file of a batch in the file manager. */
  reveal(sessionId: string, batchId: string, file: string): Promise<void>
  /** Attaches these cases to the chat's next message, each with its result in `batchId` when given. */
  attach(chatId: ChatId, caseIds: string[], batchId?: string): Promise<void>
}

export const testsContract = defineContract<TestsCalls>('tests', {
  calls: {
    detect: 'invoke',
    list: 'invoke',
    run: 'invoke',
    stop: 'invoke',
    log: 'invoke',
    openTrace: 'invoke',
    reveal: 'invoke',
    attach: 'invoke'
  }
})
