import { createCipheriv, pbkdf2Sync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { decryptMacValue, oscryptKey } from './oscrypt'

/** What OSCrypt writes on macOS, made here with Node's crypto and the same derivation. */
function encrypt(text: string, password: string): Buffer {
  const key = pbkdf2Sync(password, 'saltysalt', 1003, 16, 'sha1')
  const cipher = createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20))
  return Buffer.concat([Buffer.from('v10'), cipher.update(text, 'utf8'), cipher.final()])
}

describe("vQA's keys, decrypted with its keychain password", () => {
  it('reads a value made with the same derivation', () => {
    const value = encrypt('sk-ant-api03-abcdef', 'vqa-keychain-password')
    expect(decryptMacValue(value, oscryptKey('vqa-keychain-password'))).toBe('sk-ant-api03-abcdef')
  })

  it("reads what Electron 45's safeStorage.encryptString wrote (macOS, --use-mock-keychain, whose password is mock_password)", () => {
    const value = Buffer.from('djEw5Z9LMhuArP+vTs+In2jm4nkygr5qcW9f7vzAqWdMRQhCxCdR0Tb/6HdH7WRQOG/G', 'base64')
    expect(decryptMacValue(value, oscryptKey('mock_password'))).toBe('sk-test-123 hello world, a longer secret value')
  })

  it('reads a value with line breaks and tabs (a PEM key), not one with other control characters', () => {
    const pem = '-----BEGIN KEY-----\r\nabc\tdef\n-----END KEY-----\n'
    expect(decryptMacValue(encrypt(pem, 'p'), oscryptKey('p'))).toBe(pem)
    expect(decryptMacValue(encrypt('a\u0000b', 'p'), oscryptKey('p'))).toBeUndefined()
  })

  it('gives nothing for another password, another format or a truncated value', () => {
    const value = encrypt('lin_api_123', 'right')
    expect(decryptMacValue(value, oscryptKey('wrong'))).toBeUndefined()
    expect(decryptMacValue(Buffer.from('plain text'), oscryptKey('right'))).toBeUndefined()
    expect(decryptMacValue(value.subarray(0, value.length - 1), oscryptKey('right'))).toBeUndefined()
  })
})
