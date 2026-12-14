/**
 * Error codes Windows gives a file or folder another process holds for a moment: OneDrive or an antivirus reading one
 * just written, the indexer, an editor. Elsewhere they mean a lasting refusal, which a retry leaves as it was.
 */
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES'])

export const isLocked = (error: unknown): boolean => LOCKED.has((error as NodeJS.ErrnoException | undefined)?.code ?? '')

const sleepSync = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/**
 * Runs `fn`, and again while it fails on a lock (`LOCKED`): `tries` times in all, waiting 50, 100, 200, 400 ms between
 * them (≈750 ms at worst, only when it fails). Any other error, or the last try's, is thrown as it was. Synchronous, for
 * the `fs` calls that make a session's files folder in a project OneDrive syncs.
 */
export function retryLocked<T>(fn: () => T, options: { tries?: number; delayMs?: number; sleep?: (ms: number) => void } = {}): T {
  const { tries = 5, delayMs = 50, sleep = sleepSync } = options
  for (let attempt = 1; ; attempt++) {
    try {
      return fn()
    } catch (error) {
      if (attempt >= tries || !isLocked(error)) throw error
      sleep(delayMs * 2 ** (attempt - 1))
    }
  }
}
