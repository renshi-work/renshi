/** The Terminal feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { TerminalManager, type Pty, type PtyProcess } from './terminals'
export { terminalHandlers, type TerminalHandlersDeps } from './handlers'
export { nodePty } from './node-pty'
