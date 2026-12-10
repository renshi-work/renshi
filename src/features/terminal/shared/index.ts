import { defineContract } from '../../../shared/ipc-contract'
import type { TerminalInfo } from './types'

export type * from './types'

/** What the renderer asks of main about the Terminal's shells: `window.api.terminal`. */
export interface TerminalCalls {
  /** The session's shells, exited ones included, oldest first. */
  list(sessionId: string): Promise<TerminalInfo[]>
  /** Starts a shell in the session's folder with its variables; with `command` (Run), that command in it. */
  create(sessionId: string, command?: string): Promise<TerminalInfo>
  /** The shell's output so far (its last 256 KB), to redraw a view that (re)attaches. */
  output(terminalId: string): Promise<string>
  /** Keys typed in the view. */
  write(terminalId: string, data: string): void
  resize(terminalId: string, cols: number, rows: number): void
  /** Ends the shell (if it still runs) and forgets it. */
  close(terminalId: string): Promise<void>
}

export interface TerminalEvents {
  /** A shell printed something. */
  data: { terminalId: string; data: string }
  /** A shell exited. */
  exit: { terminalId: string; code: number }
  /** What runs in a shell changed (`TerminalInfo.running`; unset: back at its prompt). */
  running: { terminalId: string; running?: string }
}

export const terminalContract = defineContract<TerminalCalls, TerminalEvents>('terminal', {
  calls: { list: 'invoke', create: 'invoke', output: 'invoke', write: 'send', resize: 'send', close: 'invoke' },
  events: { data: true, exit: true, running: true }
})
