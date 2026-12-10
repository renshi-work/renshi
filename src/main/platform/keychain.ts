import { execFile } from 'node:child_process'

/**
 * The macOS login keychain through Apple's `security` tool (no shell). Elsewhere there is no such keychain: every
 * function answers as if the item were missing.
 */

const SECURITY = '/usr/bin/security'
const mac = process.platform === 'darwin'

function security(args: string[], timeout: number): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(SECURITY, args, { timeout, encoding: 'utf8' }, (err, stdout) => resolve({ ok: !err, out: stdout ?? '' }))
  })
}

/**
 * Whether a generic password item is there. Reads its attributes only, which macOS gives without asking the user.
 */
export async function hasKeychainItem(service: string, account: string): Promise<boolean> {
  if (!mac) return false
  return (await security(['find-generic-password', '-s', service, '-a', account], 10_000)).ok
}

/**
 * A generic password item's secret, or null when it is missing, the user refused or did not answer within 2 minutes.
 * macOS shows its own prompt ("… wants to use your confidential information stored in …") and waits for the user.
 */
export async function keychainPassword(service: string, account: string): Promise<string | null> {
  if (!mac) return null
  const { ok, out } = await security(['find-generic-password', '-s', service, '-a', account, '-w'], 2 * 60_000)
  // `-w` prints the password and a line break.
  const password = out.replace(/\r?\n$/, '')
  return ok && password ? password : null
}
