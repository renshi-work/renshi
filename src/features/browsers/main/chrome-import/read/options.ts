import { execFile } from 'node:child_process'
import type { ChromiumBrowser } from '../../../shared'
import type { KeychainRead } from './keychain'

/** The OS whose browser folders and keys are read. */
export type ReaderOs = 'mac' | 'windows' | 'linux'

export interface CommandResult {
  /** The exit code; -1 when it couldn't start (not installed) or was stopped. */
  code: number
  stdout: string
  stderr: string
}

/** Runs a program without a shell (Linux's `secret-tool`). */
export type CommandRunner = (command: string, args: string[], options?: { timeout?: number }) => Promise<CommandResult>

/** What `createChromeReader` reads with; every one has a default for the app, the tests give their own. */
export interface ChromeReaderOptions {
  /** Default: this computer's. */
  os?: ReaderOs
  /** Default: the user's home folder and `process.env` (Windows' `LOCALAPPDATA`, Linux's `XDG_CONFIG_HOME`). */
  home?: string
  env?: NodeJS.ProcessEnv
  /** The user data folder of each browser; default: where each one keeps it on `os` (`userDataRoots`). */
  roots?: Partial<Record<ChromiumBrowser, string>>
  /**
   * One fake user data folder read as Chrome, in place of every browser (`RENSHI_CHROME_ROOT`, given only when not
   * packaged: `devChromeRoot`). Its cookies' password is the file `Renshi Test Password` in it: no Keychain.
   */
  testRoot?: string
  run?: CommandRunner
  /** macOS's Keychain; default: read in this process through the Security framework (`readKeychain`). */
  keychain?: KeychainRead
  /** Where the databases are copied before being read; default: the OS's temporary folder. */
  tmp?: string
  /** Epoch ms; default `Date.now`. */
  now?: () => number
}

/** The file of a test root holding its cookies' password (`ChromeReaderOptions.testRoot`). */
export const TEST_PASSWORD_FILE = 'Renshi Test Password'

/** `RENSHI_CHROME_ROOT`, honoured only when the app is not packaged (`app.isPackaged`, given by the caller). */
export function devChromeRoot(packaged: boolean, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return packaged ? undefined : env.RENSHI_CHROME_ROOT?.trim() || undefined
}

export const runCommand: CommandRunner = (command, args, options) =>
  new Promise((resolve) => {
    execFile(command, args, { timeout: options?.timeout ?? 30_000, encoding: 'utf8', windowsHide: true }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? ((err as { code: number }).code) : -1) : 0
      resolve({ code, stdout: stdout ?? '', stderr: stderr ?? '' })
    })
  })
