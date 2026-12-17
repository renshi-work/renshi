import type { AppKeyCheck, AppManifest } from './apps'
import { isSecretKey, parseHostPattern } from './keys'
import type { AppAccount } from './types'

/**
 * Several accounts of one installation (SDK 1.6, manifest `accounts`: Mail's mailboxes). The first is the
 * installation's flat keys, as every installation had them before: account `1`, its holder the installation itself, so
 * nothing moves. Each other one is an `AppAccount` of `AppInstallation.accounts`, a holder of its own,
 * `<installationId>~<accountId>`. Nothing else compares an account to `1` or splits a holder on `~`: these do.
 */

/** The first account: the installation's flat keys. */
const FIRST = '1'
const SEPARATOR = '~'
/** An account's id after the first: 8 of these, at random. */
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const ACCOUNT_ID = /^[a-z0-9]{8}$/

/** Whether `id` names an account: `1`, or 8 lower-case letters and digits. */
export const isAccountId = (id: string) => id === FIRST || ACCOUNT_ID.test(id)

/** The first account (the installation's flat keys): what an `account` left out means. */
export const isFirstAccount = (id: string) => id === FIRST

/** A new account's id: 8 random characters, never `1`. */
export function newAccountId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

/** Who holds an account's keys: the installation for the first, else `<installationId>~<accountId>`. */
export function accountHolderId(installationId: string, account: string): string {
  return account === FIRST ? installationId : `${installationId}${SEPARATOR}${account}`
}

/** A holder id taken apart: whose it is (an installation, a preview) and which of its accounts (`1` without `~`). */
export function parseHolderId(holderId: string): { holder: string; account: string } {
  const at = holderId.lastIndexOf(SEPARATOR)
  if (at < 0) return { holder: holderId, account: FIRST }
  return { holder: holderId.slice(0, at), account: holderId.slice(at + 1) }
}

/** What holds accounts: an installation (or a preview, which only has the flat keys). */
export interface AccountsHolder {
  createdAt?: number
  keys?: string[]
  keyValues?: Record<string, string>
  keyChecks?: Record<string, AppKeyCheck>
  keyHosts?: Record<string, string[]>
  accounts?: AppAccount[]
}

/** Every account of a holder: `1` when its flat keys hold any, then `accounts` in the order they were added. */
export function accountsOf(holder: AccountsHolder): AppAccount[] {
  const { createdAt = 0, keys, keyValues, keyChecks, keyHosts, accounts = [] } = holder
  const flat = !!keys?.length || Object.keys(keyValues ?? {}).length > 0
  const first: AppAccount = {
    id: FIRST,
    createdAt,
    ...(keys && { keys }),
    ...(keyValues && { keyValues }),
    ...(keyChecks && { keyChecks }),
    ...(keyHosts && { keyHosts })
  }
  return [...(flat ? [first] : []), ...accounts.filter((a) => a.id !== FIRST)]
}

/**
 * What is wrong with a manifest's `accounts`, or undefined: a key the manifest does not have, a label that is not a plain
 * key of the set, or a secret of the set whose hosts name a key outside it (account B's password toward A's server).
 */
export function accountsProblem(manifest: Pick<AppManifest, 'accounts' | 'keys'>): string | undefined {
  const accounts = manifest.accounts
  if (!accounts) return undefined
  const defs = new Map((manifest.keys ?? []).map((k) => [k.name, k]))
  if (!accounts.keys.length) return 'keys: name the keys that make one account'
  const inSet = new Set(accounts.keys)
  if (inSet.size !== accounts.keys.length) return 'keys: a key is named twice'
  const unknown = accounts.keys.find((name) => !defs.has(name))
  if (unknown) return `keys: "${unknown}" is not one of the app's keys`
  const label = defs.get(accounts.label)
  if (!label || !inSet.has(accounts.label) || isSecretKey(label)) return `label: "${accounts.label}" is not a plain key of the set`
  for (const name of accounts.keys) {
    const def = defs.get(name)
    if (!def || !isSecretKey(def)) continue
    for (const host of def.hosts ?? []) {
      const pattern = parseHostPattern(host)
      if ('problem' in pattern) continue
      const key = 'key' in pattern ? pattern.key : undefined
      if (key && !inSet.has(key)) return `keys: ${name} may go to {{${key}}}, which is not a key of the set`
    }
  }
  return undefined
}
