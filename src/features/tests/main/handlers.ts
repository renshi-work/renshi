import type { Handlers } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { Project } from '../../../shared/core/projects'
import type { TestsCalls } from '../shared'
import type { SessionTests } from './session-tests'

/** What the IPC handlers need from the app. */
export interface TestsHandlersDeps {
  /** The tests of an open session (throws when it is not open). */
  tests(sessionId: string): SessionTests
  /** The tests of the session an open chat is in (throws when the chat is closed or gone). */
  chatTests(chatId: ChatId): SessionTests
  /** Looks for Playwright again in a project's folder (saved in core's projects list) and in its sessions' folders. */
  detect(projectPath: string): Promise<Project>
  /** Shows a file or folder in the file manager (Electron's `shell.showItemInFolder`). */
  showInFolder(path: string): void
  track(event: 'tests_run', properties: { cases: number }): void
}

/** Main's side of `window.api.tests`. */
export function testsHandlers(deps: TestsHandlersDeps): Handlers<TestsCalls> {
  return {
    async detect(projectPath) {
      return deps.detect(projectPath)
    },
    list: (sessionId, refresh) => deps.tests(sessionId).list(refresh),
    run(sessionId, caseIds) {
      deps.track('tests_run', { cases: caseIds.length })
      return deps.tests(sessionId).run(caseIds)
    },
    async stop(sessionId) {
      deps.tests(sessionId).stop()
    },
    async log(sessionId, batchId) {
      return deps.tests(sessionId).log(batchId)
    },
    openTrace: (sessionId, batchId, file) => deps.tests(sessionId).openTrace(batchId, file),
    async reveal(sessionId, batchId, file) {
      deps.showInFolder(deps.tests(sessionId).file(batchId, file))
    },
    attach: (chatId, caseIds, batchId) => deps.chatTests(chatId).attach(chatId, caseIds, batchId)
  }
}
