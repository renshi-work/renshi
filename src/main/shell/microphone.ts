import { shell, systemPreferences } from 'electron'
import type { MicrophoneHost } from '../../features/dictation/main'
import type { MicrophoneAccess } from '../../features/dictation/shared'
import { isMac, isWindows } from '../platform'

/**
 * The OS's leave to use the microphone, for dictation (features/dictation's `MicrophoneHost`). Only macOS asks (Privacy
 * & Security → Microphone); Windows and Linux leave it to the device, so it counts as given (Windows' own privacy switch
 * then shows as a capture that fails: the composer's "Mic blocked").
 */
export const microphone: MicrophoneHost = {
  access(): MicrophoneAccess {
    if (!isMac) return 'granted'
    const status = systemPreferences.getMediaAccessStatus('microphone')
    return status === 'granted' || status === 'denied' || status === 'restricted' || status === 'not-determined' ? status : 'denied'
  },
  /** macOS shows its prompt the first time only; afterwards it answers with what the user chose. */
  async ask() {
    if (!isMac) return true
    return systemPreferences.askForMediaAccess('microphone')
  },
  async openSettings() {
    if (isMac) await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone')
    else if (isWindows) await shell.openExternal('ms-settings:privacy-microphone')
    // Linux: no settings page of its own to open.
  }
}
