/**
 * The window kept for the routines: while one has a run to come, closing the window hides it, so its sessions and their
 * agents go on (docs/architecture/routines-plan.md, decision 7). Plain Node: Electron's window is behind an interface.
 */

/** Whether closing the window only hides it. macOS apps stay open without a window; elsewhere the user can turn it off. */
export const keepsWindow = (state: { mac: boolean; waiting: boolean; keepRunning: boolean }): boolean => state.waiting && (state.mac || state.keepRunning)

/** The window, as Electron gives it. */
export interface HideableWindow {
  isDestroyed(): boolean
  isFullScreen(): boolean
  setFullScreen(on: boolean): void
  once(event: 'leave-full-screen', listener: () => void): unknown
  hide(): void
}

/**
 * Hides the window, then calls `hidden`. In full screen it leaves that first: macOS would keep the empty, black space of
 * a hidden one.
 */
export function hideWindow(win: HideableWindow, hidden: () => void) {
  const hide = () => {
    if (win.isDestroyed()) return
    win.hide()
    hidden()
  }
  if (!win.isFullScreen()) return hide()
  win.once('leave-full-screen', hide)
  win.setFullScreen(false)
}
