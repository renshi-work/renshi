import { desktopCapturer, shell, systemPreferences } from 'electron'
import type { ScreenAccess } from '../../features/feedback/main'
import { isMac } from '../platform'

/**
 * The OS's leave to record the screen, for Send feedback's recording of the window (features/feedback's
 * `RecordingHost`). Only macOS asks (Screen & System Audio Recording); Windows gives it, and Linux leaves it to the
 * desktop's portal when the window records (untested there: Linear DUC-1494).
 */
export function screenAccess(): ScreenAccess {
  if (!isMac) return 'granted'
  const status = systemPreferences.getMediaAccessStatus('screen')
  return status === 'granted' || status === 'not-determined' ? status : 'denied'
}

/** Has macOS ask the user (its prompt, shown once), then its answer: listing the windows is what makes it ask and list Renshi in System Settings. */
export async function askScreenAccess(): Promise<ScreenAccess> {
  await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } }).catch(() => [])
  return screenAccess()
}

/** Opens macOS's Screen Recording settings (nothing to open elsewhere: the leave is given). */
export async function openScreenRecordingSettings(): Promise<void> {
  if (isMac) await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
}
