import { describe, expect, it } from 'vitest'
import { linkAddress } from './link-address'

describe('the address of a typed link', () => {
  it('is a web address, its scheme added', () => {
    expect(linkAddress(' acme.com/pricing ')).toBe('https://acme.com/pricing')
    expect(linkAddress('docs/checkout.md')).toBe('https://docs/checkout.md')
  })

  it('stays as typed when it says where it goes, and empty for none', () => {
    for (const address of ['http://acme.com', 'mailto:a@acme.com', '#rules', '/docs/a.md', './a.md', '../a.md', '']) expect(linkAddress(address, { files: true })).toBe(address)
  })

  it('is a file where documents link to files', () => {
    expect(linkAddress('docs/checkout.md', { files: true })).toBe('docs/checkout.md')
    expect(linkAddress('acme.com/docs', { files: true })).toBe('https://acme.com/docs')
    expect(linkAddress('checkout.md', { files: true, was: 'file' })).toBe('checkout.md')
    expect(linkAddress('.github/ci.yml', { files: true, was: 'file' })).toBe('.github/ci.yml')
    expect(linkAddress('acme.com/docs', { files: true, was: 'file' })).toBe('https://acme.com/docs')
    expect(linkAddress('www.acme.com', { files: true, was: 'file' })).toBe('https://www.acme.com')
  })
})
