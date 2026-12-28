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

  it('with only (Sign in again), shows those keys alone, as far as the description keeps them', () => {
    const only = ['MAIL_PASSWORD']
    expect([...shownKeyNames(defs, { only, show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'], refused: [] })]).toEqual(['MAIL_PASSWORD'])
    expect([...shownKeyNames(defs, { only, show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'], refused: ['IMAP_SERVER'] })]).toEqual(['MAIL_PASSWORD'])
    // An optional secret the saved address does not need (Odoo's MCP key before 19.4) stays hidden.
    const odoo = ['ODOO_SITE', 'ODOO_KEY', 'ODOO_MCP_KEY'].map((name) => ({ name, secret: name !== 'ODOO_SITE' }) as AppKeyDef)
    expect([...shownKeyNames(odoo, { only: ['ODOO_KEY', 'ODOO_MCP_KEY'], show: ['ODOO_SITE', 'ODOO_KEY'], refused: [] })]).toEqual(['ODOO_KEY'])
  })

  it('with only, shows them all when the description keeps none (a Microsoft address: no password field there)', () => {
    expect([...shownKeyNames(defs, { only: ['MAIL_PASSWORD'], show: ['MAIL_ADDRESS'], refused: [] })]).toEqual(['MAIL_PASSWORD'])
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
