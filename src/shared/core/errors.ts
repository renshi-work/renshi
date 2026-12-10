/**
 * The message of an error thrown by a main handler, without the "Error invoking remote method '<channel>': Error: "
 * Electron's IPC puts in front of it.
 */
export function ipcErrorMessage(message: string): string {
  return message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
}

/** An error's words, whatever was thrown (never `undefined`): what a `.catch` hands a notice, a log or the user. */
export function errorMessage(err: unknown): string {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err && 'message' in err && typeof err.message === 'string'
        ? err.message
        : String(err)
  // Errors thrown in the main process reach the renderer wrapped by Electron's IPC (calls not moved to a contract yet).
  return ipcErrorMessage(message)
}
