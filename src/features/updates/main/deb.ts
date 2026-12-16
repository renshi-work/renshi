import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Whether this Linux install came from the .deb: electron-builder writes `package-type` in its resources folder. */
export function installedFromDeb(resourcesPath: string): boolean {
  try {
    return readFileSync(join(resourcesPath, 'package-type'), 'utf8').trim() === 'deb'
  } catch {
    return false
  }
}

/** How a command ended: its exit code, null when it could not start or was killed. */
export interface CommandEnd {
  code: number | null
  stderr: string
}

/** Runs a command to its end, however long the user takes to type a password. */
function run(command: string, args: string[]): Promise<CommandEnd> {
  return new Promise((resolve) => {
    execFile(command, args, { maxBuffer: 16 * 1024 * 1024 }, (error, _stdout, stderr) =>
      resolve({ code: !error ? 0 : typeof error.code === 'number' ? error.code : null, stderr })
    )
  })
}

/** pkexec's own exit codes: the user closed the password dialog; not authorized, or no dialog to ask with. */
const DISMISSED = 126
const NOT_AUTHORIZED = 127

/**
 * Installs a downloaded .deb over the running app, as root: the system asks for the password (pkexec). False when the
 * user closed that dialog; throws when it failed. Not electron-updater's own install, which freezes the app while the
 * dialog is open and asks a second time after a Cancel. apt-get rather than dpkg: it also installs new dependencies.
 */
export async function installDeb(file: string, runCommand = run): Promise<boolean> {
  const { code, stderr } = await runCommand('pkexec', ['--disable-internal-agent', 'apt-get', 'install', '-y', '-o', 'DPkg::Lock::Timeout=60', file])
  if (code === 0) return true
  if (code === DISMISSED) return false
  if (code === NOT_AUTHORIZED || code === null) throw new Error('The system did not allow it. Install the new .deb from renshi.work instead.')
  // apt's last error says why: "E: Could not get lock …".
  const reason = stderr.split('\n').findLast((line) => line.startsWith('E: '))
  throw new Error(reason?.slice(3) ?? `apt-get stopped with code ${code}.`)
}
