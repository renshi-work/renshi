import type { Handlers } from '../../../shared/ipc-contract'
import type { TerminalCalls } from '../shared'
import type { TerminalManager } from './terminals'

/** What the IPC handlers need from the app. */
export interface TerminalHandlersDeps {
  terminals: TerminalManager
  /** A session's folder and the variables its shells get (throws when the session is gone). */
  place(sessionId: string): { cwd: string; env: Record<string, string> }
}

/** Main's side of `window.api.terminal`. */
export function terminalHandlers({ terminals, place }: TerminalHandlersDeps): Handlers<TerminalCalls> {
  return {
    list: (sessionId) => terminals.list(sessionId),
    create(sessionId, command) {
      const { cwd, env } = place(sessionId)
      return terminals.create(sessionId, cwd, env, command)
    },
    output: (terminalId) => terminals.output(terminalId),
    write: (terminalId, data) => terminals.write(terminalId, data),
    resize: (terminalId, cols, rows) => terminals.resize(terminalId, cols, rows),
    close: (terminalId) => void terminals.close(terminalId)
  }
}
