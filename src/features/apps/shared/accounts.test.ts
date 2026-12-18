import { describe, expect, it } from 'vitest'
import { accountHolderId, accountInfos, holderOrAccount, installationKeysProblem, accountKeyDefs, accountsOf, accountsProblem, isAccountId, isFirstAccount, newAccountId, parseHolderId } from './accounts'
import type { AppKeyDef } from './apps'
import type { AppAccount, AppInstallation } from './types'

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

  it('gives pages and server.ts each account without a secret: its plain keys, its label, the state of its check', () => {
    const manifest = { keys: [...MAIL_KEYS, { name: 'OTHER', secret: false }], accounts: MAIL_ACCOUNTS }
    expect(accountKeyDefs(manifest).map((k) => k.name)).toEqual(MAIL_ACCOUNTS.keys)
    const holder = {
      createdAt: 1,
      keys: ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD', 'OTHER'],
      keyValues: { MAIL_ADDRESS: 'a@example.com', IMAP_SERVER: 'imap.example.com', SMTP_SERVER: 'smtp.example.com', OTHER: 'x' },
      keyChecks: { MAIL_PASSWORD: { ok: true } },
      accounts: <AppAccount[]>[
        { id: 'refusedx', createdAt: 2, keys: ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD'], keyValues: { MAIL_ADDRESS: 'b@example.com', IMAP_SERVER: 'i', SMTP_SERVER: 's' }, keyChecks: { MAIL_PASSWORD: { ok: false, line: 'Wrong password.' } } },
        // A secret wrongly kept as a plain value is never told.
        { id: 'missingx', createdAt: 3, keys: ['MAIL_ADDRESS'], keyValues: { MAIL_ADDRESS: 'c@example.com', MAIL_PASSWORD: 'leak' } },
        { id: 'uncheckd', createdAt: 4, keys: ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD'], keyValues: { MAIL_ADDRESS: 'd@example.com', IMAP_SERVER: 'i', SMTP_SERVER: 's' } }
      ]
    }
    const infos = accountInfos(holder, manifest)
    expect(infos.map((a) => [a.id, a.label, a.state, a.line])).toEqual([
      ['1', 'a@example.com', 'connected', undefined],
      ['refusedx', 'b@example.com', 'refused', 'Wrong password.'],
      ['missingx', 'c@example.com', 'missing', undefined],
      ['uncheckd', 'd@example.com', 'unchecked', undefined]
    ])
    expect(infos[0].values).toEqual({ MAIL_ADDRESS: 'a@example.com', IMAP_SERVER: 'imap.example.com', SMTP_SERVER: 'smtp.example.com' })
    expect(JSON.stringify(infos)).not.toContain('leak')
    expect(accountInfos(holder, { keys: MAIL_KEYS })).toEqual([])
  })

  it('marks an installation in Settings for a problem on any account, not only the first', () => {
    const manifest = { keys: [...MAIL_KEYS, { name: 'SIGNATURE', secret: false, optional: true }], accounts: MAIL_ACCOUNTS }
    const full = ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD']
    const first = { createdAt: 1, keys: full, keyChecks: { MAIL_PASSWORD: { ok: true } } }
    const added = (over: Partial<AppAccount> = {}): AppAccount => ({ id: 'k3j9x2qa', createdAt: 2, keys: full, ...over })
    expect(installationKeysProblem({ ...first, accounts: [added()] }, manifest)).toBeUndefined()
    expect(installationKeysProblem({ ...first, accounts: [added({ keyChecks: { MAIL_PASSWORD: { ok: false, line: 'Wrong password.' } } })] }, manifest)).toBe('refused')
    expect(installationKeysProblem({ ...first, accounts: [added({ keys: ['MAIL_ADDRESS'] })] }, manifest)).toBe('missing')
    // Only an added mailbox, none in the flat set: fine; no mailbox at all: missing.
    expect(installationKeysProblem({ createdAt: 1, accounts: [added()] }, manifest)).toBeUndefined()
    expect(installationKeysProblem({ createdAt: 1 }, manifest)).toBe('missing')
    // A key outside the set lives in the flat keys.
    const withToken = { keys: [...manifest.keys, { name: 'TOKEN' }], accounts: MAIL_ACCOUNTS }
    expect(installationKeysProblem({ ...first, accounts: [added()] }, withToken)).toBe('missing')
    // An app without `accounts`: its flat keys, as before; without its manifest, only a refusal counts.
    expect(installationKeysProblem({ keys: ['MAIL_ADDRESS'] }, { keys: MAIL_KEYS })).toBe('missing')
    expect(installationKeysProblem({ keys: full }, { keys: MAIL_KEYS })).toBeUndefined()
    expect(installationKeysProblem({}, undefined)).toBeUndefined()
  })

  it("makes an account after the first a holder of its own, with the installation's other fields untouched", () => {
    const mail: AppInstallation = {
      id: 'inst1',
      app: 'vqa/mail',
      name: 'Mail',
      createdAt: 1,
      views: [],
      keys: ['MAIL_PASSWORD'],
      keyValues: { MAIL_ADDRESS: 'a@example.com' },
      accounts: [{ id: 'k3j9x2qa', createdAt: 2, keys: ['MAIL_PASSWORD'], keyValues: { MAIL_ADDRESS: 'b@example.com' }, keyHosts: { MAIL_PASSWORD: ['imaps://{{IMAP_SERVER}}'] } }]
    }
    const settings = { apps: [mail] }
    expect(holderOrAccount(settings, 'inst1')?.keyValues).toEqual({ MAIL_ADDRESS: 'a@example.com' })
    const second = holderOrAccount(settings, 'inst1~k3j9x2qa')
    expect(second).toEqual({ id: 'inst1~k3j9x2qa', installation: mail, keys: ['MAIL_PASSWORD'], keyValues: { MAIL_ADDRESS: 'b@example.com' }, keyChecks: undefined, keyHosts: { MAIL_PASSWORD: ['imaps://{{IMAP_SERVER}}'] } })
    expect(second?.connectors).toBeUndefined()
    expect(holderOrAccount(settings, 'inst1~1')).toBeUndefined()
    expect(holderOrAccount(settings, 'inst1~zzzzzzzz')).toBeUndefined()
    expect(holderOrAccount(settings, 'inst2~k3j9x2qa')).toBeUndefined()
  })
})
