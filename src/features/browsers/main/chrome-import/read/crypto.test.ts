import { describe, expect, it } from 'vitest'
import { CHROME_EPOCH_MS, decryptCookie, deriveCookieKey, encryptCookie, toChromeTime } from './crypto'

const key = deriveCookieKey('secret', 1003)

describe('cookie encryption', () => {
  it('round-trips a v10 value with the SHA-256(host_key) prefix from meta version 24', () => {
    const encrypted = encryptCookie('héllo', '.github.com', 24, key)
    expect(encrypted.subarray(0, 3).toString()).toBe('v10')
    expect(decryptCookie(encrypted, '.github.com', 24, { v10: key })).toBe('héllo')
  })

  it('strips the prefix only from version 24', () => {
    const old = encryptCookie('value', 'github.com', 23, key)
    expect(decryptCookie(old, 'github.com', 23, { v10: key })).toBe('value')
    // Read as version 24, the missing hash is told apart from a value.
    expect(decryptCookie(old, 'github.com', 24, { v10: key })).toBeNull()
  })

  it('refuses a value whose hash names another host (a wrong key that happened to pad right, a moved row)', () => {
    const encrypted = encryptCookie('value', 'github.com', 24, key)
    expect(decryptCookie(encrypted, 'gitlab.com', 24, { v10: key })).toBeNull()
  })

  it('gives null for a wrong key, a v11 value without its key, an unknown prefix', () => {
    const encrypted = encryptCookie('value', 'github.com', 24, key)
    expect(decryptCookie(encrypted, 'github.com', 24, { v10: deriveCookieKey('other', 1003) })).toBeNull()
    expect(decryptCookie(encryptCookie('value', 'a.com', 24, key, 'v11'), 'a.com', 24, { v10: key })).toBeNull()
    expect(decryptCookie(encryptCookie('value', 'a.com', 24, key, 'v11'), 'a.com', 24, { v10: key, v11: key })).toBe('value')
    expect(decryptCookie(Buffer.from('v20abcdefabcdefabcdef'), 'a.com', 24, { v10: key })).toBeNull()
  })

  it('derives Linux’s fixed v10 key from "peanuts" in one iteration', () => {
    expect(deriveCookieKey('peanuts', 1).toString('hex')).toBe('fd621fe5a2b402539dfa147ca9272778')
  })

  it('counts Chromium’s time in µs since 1601', () => {
    expect(toChromeTime(0)).toBe(BigInt(CHROME_EPOCH_MS) * 1000n)
    expect(toChromeTime(Date.UTC(2026, 0, 1))).toBe(13_411_699_200_000_000n)
  })
})
