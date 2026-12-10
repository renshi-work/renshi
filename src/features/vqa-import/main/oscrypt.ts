import { createDecipheriv, pbkdf2Sync } from 'node:crypto'

/**
 * Chromium's OSCrypt on macOS, which Electron's synchronous `safeStorage` uses: a value is `v10` followed by
 * AES-128-CBC (PKCS#7 padding) of the text, with the key PBKDF2-HMAC-SHA1 of the keychain item's password (salt
 * "saltysalt", 1003 iterations, 16 bytes) and an IV of 16 spaces. Checked against Electron 45's own output
 * (oscrypt.test.ts). Only reading is needed here: values are encrypted again with Renshi's own `safeStorage`.
 */

const PREFIX = 'v10'

/** Control characters text may hold: a line break or a tab (a pasted key, a PEM). */
const TEXT_CONTROLS = new Set(['\n', '\r', '\t'])

/** The AES key derived from a "<App> Safe Storage" keychain password. */
export const oscryptKey = (password: string): Buffer => pbkdf2Sync(password, 'saltysalt', 1003, 16, 'sha1')

/** The text of a `safeStorage.encryptString` value made on macOS with `key`; undefined when the key is not its own. */
export function decryptMacValue(value: Buffer, key: Buffer): string | undefined {
  if (value.subarray(0, PREFIX.length).toString('latin1') !== PREFIX) return undefined
  const body = value.subarray(PREFIX.length)
  if (body.length === 0 || body.length % 16 !== 0) return undefined
  try {
    const decipher = createDecipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20))
    const text = Buffer.concat([decipher.update(body), decipher.final()])
    // A wrong key passes the padding check about once in 256 tries: what comes out is then not text.
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(text)
    return [...decoded].some((c) => (c.charCodeAt(0) < 0x20 && !TEXT_CONTROLS.has(c)) || c.charCodeAt(0) === 0x7f) ? undefined : decoded
  } catch {
    return undefined
  }
}
