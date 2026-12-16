import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { app } from 'electron'
import { isLinux, isMac } from '../platform'

/** Told to a Renshi the computer starts at login (Windows, Linux; macOS says it itself): its window stays hidden. */
export const AT_LOGIN = '--opened-at-login'

/** Where Linux desktops look for what starts at login (the XDG autostart folder; a relative `XDG_CONFIG_HOME` counts as none). */
export function autostartFile(env: NodeJS.ProcessEnv, home: string): string {
  const config = env.XDG_CONFIG_HOME
  return join(config && isAbsolute(config) ? config : join(home, '.config'), 'autostart', 'renshi.desktop')
}

/**
 * What to start: the AppImage itself, not the program in the folder it is mounted on (`APPDIR`) for this run only. A
 * Renshi started from another app's AppImage (an editor's terminal) is given that one's: not its own.
 */
export const autostartProgram = (env: NodeJS.ProcessEnv, execPath: string): string =>
  env.APPIMAGE && env.APPDIR && execPath.startsWith(`${env.APPDIR}/`) ? env.APPIMAGE : execPath

/** A path as the Exec key takes it: quoted, its special characters escaped, then the escapes every value of the file has. */
const execPath = (path: string) => `"${path.replace(/[\\"`$]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%')}"`

/** The Exec line of the autostart file. */
const execLine = (program: string) => `Exec=${execPath(program)} ${AT_LOGIN}`

/** The autostart file's text. `TryExec`: the desktop skips it once Renshi is gone (a deb removed, the AppImage deleted). */
export function autostartEntry(program: string): string {
  return ['[Desktop Entry]', 'Type=Application', 'Name=Renshi', execLine(program), `TryExec=${program.replaceAll('\\', '\\\\')}`, 'Terminal=false', ''].join('\n')
}

/** Whether the autostart file there already starts this program: then it stays as it is, with what the desktop's own settings wrote in it. */
export const startsAtLogin = (entry: string, program: string): boolean => entry.split(/\r?\n/).includes(execLine(program))

function setAutostart(on: boolean) {
  const file = autostartFile(process.env, homedir())
  if (!on) return rmSync(file, { force: true })
  const program = autostartProgram(process.env, process.execPath)
  let there = ''
  try {
    there = readFileSync(file, 'utf8')
  } catch {
    // Not there yet.
  }
  if (startsAtLogin(there, program)) return
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, autostartEntry(program))
}

function setLoginItem(on: boolean) {
  if (isLinux) return setAutostart(on)
  const options = isMac ? {} : { args: [AT_LOGIN] }
  const now = app.getLoginItemSettings(options)
  // Already so, or turned off in the system's own settings (macOS's Login Items, Windows' Startup apps), which have the last word.
  if (now.openAtLogin === on || (on && isMac && now.status === 'requires-approval')) return
  app.setLoginItemSettings({ ...options, openAtLogin: on })
}

/**
 * Keeps the computer's list of what starts at login with the setting "Open Renshi when you log in": now when it is on
 * (an AppImage may have moved), and at each change. An unpackaged build never touches it: that would register Electron.
 */
export function followLoginSetting(options: { packaged: boolean; on(): boolean; onChange(listener: () => void): void }) {
  if (!options.packaged) return
  const apply = (on: boolean) => {
    try {
      setLoginItem(on)
    } catch (err) {
      console.warn('Open at login:', err)
    }
  }
  let last = options.on()
  if (last) apply(true)
  options.onChange(() => {
    const on = options.on()
    if (on === last) return
    last = on
    apply(on)
  })
}

/** This launch is the computer's, at login: the window is made, and not shown. */
export function openedAtLogin(argv: readonly string[]): boolean {
  return argv.includes(AT_LOGIN) || (isMac && app.getLoginItemSettings().wasOpenedAtLogin)
}
