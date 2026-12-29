import { createCipheriv, createDecipheriv, createHash, pbkdf2Sync } from 'node:crypto'

/**
 * Chromium's cookie encryption on macOS and Linux: `v10` / `v11` + AES-128-CBC, the key PBKDF2-SHA1 of the browser's
 * password with the salt "saltysalt" (1003 iterations on macOS, 1 on Linux), the IV 16 spaces. From the cookie
 * database's meta `version` 24 the plaintext starts with SHA-256 of the cookie's `host_key`. And Chromium's times.
 */

/** Milliseconds between Chromium's epoch (1601-01-01 UTC, its times in µs) and the UNIX epoch. */
export const CHROME_EPOCH_MS = 11_644_473_600_000

/** Iterations of the key's PBKDF2: macOS's Keychain password, Linux's "peanuts" and libsecret's. */
export const MAC_ITERATIONS = 1003
export const LINUX_ITERATIONS = 1

/** The cookie database's meta version from which a value starts with SHA-256(host_key). */
export const HASH_PREFIX_VERSION = 24

const IV = Buffer.alloc(16, ' ')

export interface CookieKeys {
  v10: Buffer
  v11?: Buffer
}

export function deriveCookieKey(password: string, iterations: number): Buffer {
  return pbkdf2Sync(password, 'saltysalt', iterations, 16, 'sha1')
}

/** A cookie's value, or null when it can't be decrypted (an unknown prefix, no key for it, a key that changed). */
export function decryptCookie(encrypted: Uint8Array, hostKey: string, metaVersion: number, keys: CookieKeys): string | null {
  const data = Buffer.from(encrypted)
  const prefix = data.subarray(0, 3).toString('latin1')
  const key = prefix === 'v10' ? keys.v10 : prefix === 'v11' ? keys.v11 : undefined
  if (!key) return null
  let plain: Buffer
  try {
    const decipher = createDecipheriv('aes-128-cbc', key, IV)
    plain = Buffer.concat([decipher.update(data.subarray(3)), decipher.final()])
  } catch {
    return null
  }
  if (metaVersion >= HASH_PREFIX_VERSION) {
    // The prefix also tells a wrong key whose padding happened to look right.
    if (plain.length < 32 || !plain.subarray(0, 32).equals(hostHash(hostKey))) return null
    plain = plain.subarray(32)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(plain)
  } catch {
    return null
  }
}

/** The other way, for the fixture profiles (`test-profile.ts`): what Chromium writes for `value`. */
export function encryptCookie(value: string, hostKey: string, metaVersion: number, key: Buffer, prefix: 'v10' | 'v11' = 'v10'): Buffer {
  const plain = Buffer.from(value, 'utf8')
  const body = metaVersion >= HASH_PREFIX_VERSION ? Buffer.concat([hostHash(hostKey), plain]) : plain
  const cipher = createCipheriv('aes-128-cbc', key, IV)
  return Buffer.concat([Buffer.from(prefix, 'latin1'), cipher.update(body), cipher.final()])
}

function hostHash(hostKey: string): Buffer {
  return createHash('sha256').update(hostKey, 'utf8').digest()
}

/** Epoch ms as Chromium's µs since 1601 (a bigint: they pass 2^53). */
export function toChromeTime(ms: number): bigint {
  return (BigInt(Math.floor(ms)) + BigInt(CHROME_EPOCH_MS)) * 1000n
}
