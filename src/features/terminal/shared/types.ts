/**
 * The terminal feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */

export interface TerminalInfo {
  id: string
  sessionId: string
  title: string
  /** Set for terminals started by Run. */
  command?: string
  /** Exit code, once the shell has exited. */
  exited?: number
  /**
   * What runs in it besides the shell (its foreground process, e.g. "node"; Run's command while its shell lives, where
   * the OS does not tell, as on Windows): closing the shell stops it. Unset while the shell waits at its prompt.
   */
  running?: string
}
