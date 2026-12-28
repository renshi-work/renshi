import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { win32 } from 'node:path'

/**
 * Copied files on Windows: Explorer pastes CF_HDROP, which Electron cannot write, so Windows PowerShell 5.1 puts them
 * there (`Set-Clipboard -LiteralPath`). Never `pwsh`: PowerShell 7's `Set-Clipboard` takes text only.
 */

const psQuote = (text: string) => `'${text.replace(/'/g, "''")}'`

/** The script putting `paths` (absolute) on the clipboard as copied files. */
export function copyFilesScript(paths: readonly string[]): string {
  return `$ErrorActionPreference = 'Stop'\nSet-Clipboard -LiteralPath ${paths.map(psQuote).join(', ')}`
}

/** Windows PowerShell 5.1 by its absolute path, else the PATH's. */
function windowsPowerShell(): string {
  const path = win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return existsSync(path) ? path : 'powershell.exe'
}

/** Windows only: puts `paths` on the clipboard as files copied in Explorer; rejects in words for the user. */
export function copyFilesToClipboard(paths: readonly string[]): Promise<void> {
  const script = Buffer.from(copyFilesScript(paths), 'utf16le').toString('base64')
  const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', script]
  return new Promise((resolve, reject) => {
    execFile(windowsPowerShell(), args, { timeout: 10_000, windowsHide: true }, (err) => (err ? reject(new Error('The clipboard did not take the files.', { cause: err })) : resolve()))
  })
}
