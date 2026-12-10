import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { shell } from 'electron'
import type { NotificationSound } from '../../shared/app-settings'
import { findOnPath, isLinux, isMac } from '../platform'

/** The freedesktop theme's "complete" sound, which most Linux desktops ship. */
const FREEDESKTOP_COMPLETE = '/usr/share/sounds/freedesktop/stereo/complete.oga'

/**
 * Plays one of the macOS system sounds. Linux plays the desktop's "complete" sound (whatever the
 * choice) when canberra or PulseAudio's player is there; everything else gets the system beep.
 */
export function playSound(sound: NotificationSound) {
  if (isMac) {
    execFile('afplay', [`/System/Library/Sounds/${sound}.aiff`], () => {})
    return
  }
  if (!isLinux) return shell.beep()
  void (async () => {
    const canberra = await findOnPath('canberra-gtk-play')
    if (canberra) return execFile(canberra, ['-i', 'complete'], (err) => err && shell.beep())
    const paplay = existsSync(FREEDESKTOP_COMPLETE) ? await findOnPath('paplay') : undefined
    if (paplay) return execFile(paplay, [FREEDESKTOP_COMPLETE], (err) => err && shell.beep())
    shell.beep()
  })()
}
