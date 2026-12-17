import { describe, expect, it } from 'vitest'
import { accountHolderId, accountsOf, accountsProblem, isAccountId, isFirstAccount, newAccountId, parseHolderId } from './accounts'
import type { AppKeyDef } from './apps'

const MAIL_KEYS: AppKeyDef[] = [
  { name: 'MAIL_ADDRESS', secret: false },
  { name: 'IMAP_SERVER', secret: false },
  { name: 'SMTP_SERVER', secret: false },
  { name: 'MAIL_PASSWORD', hosts: ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'] }
]
const MAIL_ACCOUNTS = { keys: ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD'], label: 'MAIL_ADDRESS', noun: 'mailbox', plural: 'Mailboxes' }

describe('accounts', () => {
  it('holds the first account in the installation itself, the others in `<installation>~<account>`', () => {
    expect(accountHolderId('inst1', '1')).toBe('inst1')
    expect(accountHolderId('inst1', 'k3j9x2qa')).toBe('inst1~k3j9x2qa')
    expect(parseHolderId('inst1')).toEqual({ holder: 'inst1', account: '1' })
    expect(parseHolderId('inst1~k3j9x2qa')).toEqual({ holder: 'inst1', account: 'k3j9x2qa' })
    // A preview's holder keeps its own form.
    expect(parseHolderId(accountHolderId('preview-s1--a1', 'abcdefgh'))).toEqual({ holder: 'preview-s1--a1', account: 'abcdefgh' })
  })

  it('makes ids of 8 random characters, never 1', () => {
    const ids = new Set(Array.from({ length: 200 }, newAccountId))
    expect(ids.size).toBe(200)
    for (const id of ids) {
      expect(isAccountId(id)).toBe(true)
      expect(isFirstAccount(id)).toBe(false)
    }
    expect(isAccountId('1')).toBe(true)
    expect(isAccountId('../x')).toBe(false)
    expect(isAccountId('ABCDEFGH')).toBe(false)
  })

  it('lists 1 when the flat set has keys, then the added accounts', () => {
    const added = { id: 'k3j9x2qa', createdAt: 5, keyValues: { MAIL_ADDRESS: 'b@example.com' } }
    expect(accountsOf({ createdAt: 1, keys: ['MAIL_PASSWORD'], keyValues: { MAIL_ADDRESS: 'a@example.com' }, accounts: [added] })).toEqual([
      { id: '1', createdAt: 1, keys: ['MAIL_PASSWORD'], keyValues: { MAIL_ADDRESS: 'a@example.com' } },
      added
    ])
    expect(accountsOf({ createdAt: 1, accounts: [added] })).toEqual([added])
    expect(accountsOf({ createdAt: 1 })).toEqual([])
  })

  it("accepts Mail's set", () => {
    expect(accountsProblem({ keys: MAIL_KEYS, accounts: MAIL_ACCOUNTS })).toBeUndefined()
    expect(accountsProblem({ keys: MAIL_KEYS })).toBeUndefined()
  })

  it('refuses a key outside the manifest, a label that is not a plain key of the set, a secret going outside the set', () => {
    expect(accountsProblem({ keys: MAIL_KEYS, accounts: { ...MAIL_ACCOUNTS, keys: [...MAIL_ACCOUNTS.keys, 'NOPE'] } })).toMatch(/"NOPE" is not one of the app's keys/)
    expect(accountsProblem({ keys: MAIL_KEYS, accounts: { ...MAIL_ACCOUNTS, keys: [] } })).toMatch(/name the keys/)
    expect(accountsProblem({ keys: MAIL_KEYS, accounts: { ...MAIL_ACCOUNTS, label: 'MAIL_PASSWORD' } })).toMatch(/not a plain key of the set/)
    expect(accountsProblem({ keys: MAIL_KEYS, accounts: { keys: ['MAIL_PASSWORD', 'IMAP_SERVER', 'SMTP_SERVER'], label: 'MAIL_ADDRESS' } })).toMatch(/not a plain key of the set/)
    // The password stays in the set, its SMTP server does not: account B's password could go to A's server.
    expect(accountsProblem({ keys: MAIL_KEYS, accounts: { keys: ['MAIL_ADDRESS', 'IMAP_SERVER', 'MAIL_PASSWORD'], label: 'MAIL_ADDRESS' } })).toMatch(
      /MAIL_PASSWORD may go to \{\{SMTP_SERVER\}\}/
    )
  })
})
