import { describe, expect, it } from 'vitest'
import { cutValue, MAX_VALUE } from './gen-ai'
import { redactSecrets } from './redact'

const KEY = 'sk-live-0123456789abcdef'

describe('redactSecrets', () => {
  it('masks the given secrets wherever they appear', () => {
    const args = JSON.stringify({ command: `curl -H "Authorization: Bearer ${KEY}" api.test` })
    const out = redactSecrets(args, [KEY])
    expect(out).not.toContain(KEY)
    expect(out).toContain('Bearer ‹secret›')
  })

  it('masks the longest secret first and ignores empty and short values', () => {
    expect(redactSecrets('abcdefgh and abcd and ab', ['abcd', 'abcdefgh', '', 'ab'])).toBe('‹secret› and ‹secret› and ab')
  })

  it('masks a key the cut would split, because it runs before the cut', () => {
    const text = 'a'.repeat(7990) + KEY + 'b'.repeat(9000 - 7990 - KEY.length)
    const out = cutValue(redactSecrets(text, [KEY]))
    expect(out.startsWith('a'.repeat(7990) + '‹secret›')).toBe(true)
    expect(out).not.toContain(KEY.slice(0, MAX_VALUE - 7990))
  })

  it('masks the password of a URL with credentials', () => {
    expect(redactSecrets('clone https://ana:hunter22@git.example.com/repo.git now', [])).toBe('clone https://ana:‹secret›@git.example.com/repo.git now')
  })

  it('masks secret query parameters and keeps ordinary ones', () => {
    expect(redactSecrets('open https://x.test/a?token=abc123&page=2&api_key=zzz9 then', [])).toBe('open https://x.test/a?token=‹secret›&page=2&api_key=‹secret› then')
    expect(redactSecrets('see https://x.test/list?page=2', [])).toBe('see https://x.test/list?page=2')
  })

  it('masks an OAuth code only beside a state', () => {
    expect(redactSecrets('https://x.test/cb?code=abc&state=s1', [])).toBe('https://x.test/cb?code=‹secret›&state=s1')
    expect(redactSecrets('https://x.test/shop?code=FR', [])).toBe('https://x.test/shop?code=FR')
  })
})
