import type { Tracing } from './service'

/** Electron's `will-quit` event, as far as the flush needs it. */
export interface QuitEvent {
  preventDefault(): void
}

/**
 * What is ready leaves before Renshi quits, `ms` at most, once. It waits for `will-quit`: by then the windows have
 * closed and the unsaved files were saved or dropped, so a quit the user cancels touches no turn. An update flushes
 * before `quitAndInstall` (`beforeUpdate`), and its quit then goes through untouched.
 */
export function quitFlush(tracing: Pick<Tracing, 'active' | 'flush'>, quit: () => void, ms = 2000) {
  let flushed = false
  return {
    /** The `will-quit` listener: holds the quit while the traces leave, then quits again. */
    willQuit(event: QuitEvent) {
      if (flushed || !tracing.active()) return
      flushed = true
      event.preventDefault()
      void tracing.flush(ms).finally(quit)
    },
    /** The updater's flush, after it may quit and before `quitAndInstall`. */
    async beforeUpdate() {
      flushed = true
      await tracing.flush(ms)
    }
  }
}
