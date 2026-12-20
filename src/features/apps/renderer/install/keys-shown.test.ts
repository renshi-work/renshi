import { describe, expect, it } from 'vitest'
import type { AppKeyDef } from '../../shared'
import { blockingProblem, shownKeyNames } from './keys-shown'

const defs = ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD'].map((name) => ({ name, secret: name === 'MAIL_PASSWORD' }) as AppKeyDef)

describe('shownKeyNames', () => {
  it('shows the keys the description keeps, and a refused one it hid', () => {
    expect([...shownKeyNames(defs, { show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'], refused: [] })]).toEqual(['MAIL_ADDRESS', 'MAIL_PASSWORD'])
    expect([...shownKeyNames(defs, { show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'], refused: ['IMAP_SERVER'] })]).toEqual(['MAIL_ADDRESS', 'IMAP_SERVER', 'MAIL_PASSWORD'])
    expect(shownKeyNames(defs, { refused: [] }).size).toBe(4)
  })

  it('with only (Sign in again), shows those keys alone, whatever the description shows', () => {
    const only = ['MAIL_PASSWORD']
    expect([...shownKeyNames(defs, { only, show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'], refused: [] })]).toEqual(['MAIL_PASSWORD'])
    expect([...shownKeyNames(defs, { only, show: ['MAIL_ADDRESS'], refused: ['IMAP_SERVER'] })]).toEqual(['MAIL_PASSWORD'])
  })
})

describe('blockingProblem', () => {
  const described = { problem: { key: 'MAIL_ADDRESS', line: 'No' } }
  it('blocks on a problem, unless it is about a key the form does not ask for', () => {
    expect(blockingProblem(null)).toBe(false)
    expect(blockingProblem({})).toBe(false)
    expect(blockingProblem(described)).toBe(true)
    expect(blockingProblem(described, ['MAIL_ADDRESS'])).toBe(true)
    expect(blockingProblem(described, ['MAIL_PASSWORD'])).toBe(false)
  })
})
