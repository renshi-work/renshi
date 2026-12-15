import { describe, expect, it } from 'vitest'
import { mayAskFavicon } from './favicon-rule'

const settings = { projects: { shop: { environments: [{ url: 'https://staging.example.com/app' }, {}] }, empty: {} } }

describe('mayAskFavicon', () => {
  it('asks any site for a link the user wrote', () => {
    expect(mayAskFavicon('https://anything.example.org/x', 'user', {})).toBe(true)
  })

  it("asks only an environment's site for a link the agent wrote", () => {
    expect(mayAskFavicon('https://staging.example.com/login?a=1', 'agent', settings)).toBe(true)
    expect(mayAskFavicon('https://secret.staging.example.com/', 'agent', settings)).toBe(false)
    expect(mayAskFavicon('http://staging.example.com/', 'agent', settings)).toBe(false)
    expect(mayAskFavicon('https://staging.example.com/', 'agent', {})).toBe(false)
  })

  it('never asks for an address without a site', () => {
    for (const url of ['', 'not a url', 'other.md', 'mailto:qa@example.com']) {
      expect(mayAskFavicon(url, 'user', settings)).toBe(false)
      expect(mayAskFavicon(url, 'agent', settings)).toBe(false)
    }
  })
})
