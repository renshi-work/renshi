import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppAction, AppInstallation, AppKeyDef, AppManifest } from '../../shared'
import type { FetchScope } from '../server/fetch'

/**
 * Several accounts of one installation (SDK 1.6), through the real holders and keys: account `1` is the flat keys, any
 * other a holder `<id>~<account>` with its own keychain entries and frozen hosts.
 */

const userData = mkdtempSync(join(tmpdir(), 'renshi-accounts-'))
const MAIL_KEYS: AppKeyDef[] = [
  { name: 'MAIL_ADDRESS', secret: false },
  { name: 'IMAP_SERVER', secret: false },
  { name: 'SMTP_SERVER', secret: false },
  { name: 'MAIL_PASSWORD', hosts: ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'] }
]
const MANIFEST: AppManifest = {
  name: 'Mail',
  keys: MAIL_KEYS,
  accounts: { keys: MAIL_KEYS.map((k) => k.name), label: 'MAIL_ADDRESS', noun: 'mailbox', plural: 'Mailboxes' }
}

const state = vi.hoisted(() => ({
  settings: { apps: [] as AppInstallation[], appPreviews: {} },
  secrets: new Map<string, string>(),
  /** The values each check's server.ts could fill, by key. */
  checked: [] as Record<string, string | undefined>[],
  refreshed: [] as string[],
  /** What the app's check answers instead, when set. */
  answer: undefined as Record<string, unknown> | undefined,
  /** The app's check throws (what an app does offline). */
  throws: false
}))

vi.mock('../electron', () => ({ userData: () => userData }))
vi.mock('../host', () => ({
  getSettings: () => state.settings,
  knownProject: () => undefined,
  applySettingsAction: (action: AppAction) => {
    if (action.type !== 'app.save') throw new Error(`Not in this test: ${action.type}`)
    const { installation } = action
    state.settings = { ...state.settings, apps: state.settings.apps.map((a) => (a.id === installation.id ? installation : a)) }
  },
  appsHost: () => ({
    secrets: {
      get: (id: string) => state.secrets.get(id),
      set: (id: string, value: string | null) => (value ? state.secrets.set(id, value) : state.secrets.delete(id)),
      ids: () => [...state.secrets.keys()],
      prune: (keep: (id: string) => boolean) => {
        for (const id of [...state.secrets.keys()]) if (!keep(id)) state.secrets.delete(id)
      }
    }
  })
}))
vi.mock('../build/compile', () => ({ buildServer: async () => ({ code: '', dir: '/app' }), readManifest: () => MANIFEST }))
vi.mock('../connector/connector', () => ({ refreshConnector: async (id: string) => void state.refreshed.push(id) }))
vi.mock('../data/data', () => ({ closeAppDb: () => {}, DB_FILE: 'data.sqlite' }))
vi.mock('../sharing/folders', () => ({ appDir: (id: string) => `/apps/${id}` }))
// The app's check: refuses the password "wrong", else accepts; what it could fill is kept.
vi.mock('../server/server', () => ({
  withFreshServer: (_data: string, _server: unknown, scope: FetchScope, use: (exports: Record<string, unknown>) => Promise<unknown>) =>
    use({
      checkKeys: () => {
        const seen = Object.fromEntries(MAIL_KEYS.map((k) => [k.name, scope.key?.(k.name)]))
        state.checked.push(seen)
        if (state.throws) throw new Error('offline')
        if (state.answer) return state.answer
        return seen.MAIL_PASSWORD === 'wrong' ? { ok: false, key: 'MAIL_PASSWORD', line: 'The server refused the password.' } : { ok: true, user: seen.MAIL_ADDRESS }
      }
    })
}))

const { addAccount, removeAccount, checkInstallationKeys } = await import('./keys')
const { fetchScope, holder, keyInUse } = await import('./holders')
const { accountInfos, accountHolderId } = await import('../../shared')

const ID = 'mail1'
const source = { kind: 'installation', installationId: ID } as const
const typed = (address: string, server: string, password: string) => ({ MAIL_ADDRESS: address, IMAP_SERVER: `imap.${server}`, SMTP_SERVER: `smtp.${server}`, MAIL_PASSWORD: password })
const mail = () => state.settings.apps.find((a) => a.id === ID)!

/** A v1 installation: one mailbox in the flat keys, as every installation had them before. */
function v1Installation(): AppInstallation {
  state.secrets.set(`${ID}:MAIL_PASSWORD`, 'pw-one')
  return {
    id: ID,
    app: 'me/mail',
    name: 'Mail',
    createdAt: 1,
    views: [],
    keys: ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD'],
    keyValues: { MAIL_ADDRESS: 'sam@one.example', IMAP_SERVER: 'imap.one.example', SMTP_SERVER: 'smtp.one.example' },
    keyHosts: { MAIL_PASSWORD: ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'] },
    keyChecks: { MAIL_PASSWORD: { ok: true, user: 'sam@one.example' } }
  }
}

beforeEach(() => {
  state.secrets.clear()
  state.checked.length = 0
  state.refreshed.length = 0
  state.answer = undefined
  state.throws = false
  state.settings = { apps: [v1Installation()], appPreviews: {} }
})

describe('accounts of an installation', () => {
  it('reads a v1 installation (flat keys only) as account 1, with nothing moved', () => {
    const before = JSON.stringify(mail())
    const infos = accountInfos(mail(), MANIFEST)
    expect(infos).toEqual([
      { id: '1', label: 'sam@one.example', values: { MAIL_ADDRESS: 'sam@one.example', IMAP_SERVER: 'imap.one.example', SMTP_SERVER: 'smtp.one.example' }, state: 'connected', createdAt: 1 }
    ])
    expect(JSON.stringify(infos)).not.toContain('pw-one')
    expect(holder(ID)?.keys).toContain('MAIL_PASSWORD')
    expect(JSON.stringify(mail())).toBe(before)
    expect([...state.secrets.keys()]).toEqual([`${ID}:MAIL_PASSWORD`])
  })

  it('adds a second account as a holder of its own: its secret in `<id>~<account>:<NAME>`, its hosts frozen with it', async () => {
    const added = await addAccount(ID, typed('mara@two.example', 'two.example', 'pw-two'))
    expect(added.ok).toBe(true)
    const account = added.ok ? added.account : ''
    expect(account).toMatch(/^[a-z0-9]{8}$/)
    const holderId = accountHolderId(ID, account)
    expect(holderId).toBe(`${ID}~${account}`)
    expect(state.secrets.get(`${holderId}:MAIL_PASSWORD`)).toBe('pw-two')
    // Account 1 is as it was.
    expect(state.secrets.get(`${ID}:MAIL_PASSWORD`)).toBe('pw-one')
    expect(mail().keyValues?.MAIL_ADDRESS).toBe('sam@one.example')
    const own = holder(holderId)!
    expect(own.keyValues).toEqual({ MAIL_ADDRESS: 'mara@two.example', IMAP_SERVER: 'imap.two.example', SMTP_SERVER: 'smtp.two.example' })
    expect(own.keyHosts).toEqual({ MAIL_PASSWORD: ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'] })
    expect(own.keyChecks?.MAIL_PASSWORD?.ok).toBe(true)
    // Its check had what was typed, never account 1's keys; an account has no servers to refresh.
    expect(state.checked).toEqual([{ MAIL_ADDRESS: 'mara@two.example', IMAP_SERVER: 'imap.two.example', SMTP_SERVER: 'smtp.two.example', MAIL_PASSWORD: 'pw-two' }])
    expect(state.refreshed).toEqual([])
    expect(accountInfos(mail(), MANIFEST).map((a) => [a.id, a.label])).toEqual([
      ['1', 'sam@one.example'],
      [account, 'mara@two.example']
    ])
    expect(keyInUse(`${holderId}:MAIL_PASSWORD`)).toBe(true)
  })

  it('checks a new account with what is typed alone: a password left out is missing, never taken from account 1', async () => {
    const { MAIL_PASSWORD: _none, ...noPassword } = typed('mara@two.example', 'two.example', '')
    expect(await addAccount(ID, noPassword)).toEqual({ ok: false, refused: ['MAIL_PASSWORD'] })
    expect(state.checked).toEqual([])
    expect(mail().accounts).toBeUndefined()
  })

  it("refuses an account already there, and keeps nothing of one the app's check refused", async () => {
    const same = await addAccount(ID, typed('Sam@One.example', 'one.example', 'pw'))
    expect(same).toEqual({ ok: false, refused: ['MAIL_ADDRESS'], lines: { MAIL_ADDRESS: 'This mailbox is already in Mail.' } })
    const refused = await addAccount(ID, typed('mara@two.example', 'two.example', 'wrong'))
    expect(refused).toEqual({ ok: false, refused: ['MAIL_PASSWORD'], lines: { MAIL_PASSWORD: 'The server refused the password.' } })
    expect(mail().accounts).toBeUndefined()
    expect([...state.secrets.keys()]).toEqual([`${ID}:MAIL_PASSWORD`])
  })

  it('gives the first account ever to the flat keys (account 1)', async () => {
    state.secrets.clear()
    state.settings = { apps: [{ id: ID, app: 'me/mail', name: 'Mail', createdAt: 1, views: [] }], appPreviews: {} }
    expect(await addAccount(ID, typed('sam@one.example', 'one.example', 'pw-one'))).toEqual({ ok: true, account: '1' })
    expect(state.secrets.get(`${ID}:MAIL_PASSWORD`)).toBe('pw-one')
    expect(mail().accounts).toBeUndefined()
  })

  it("fills each account's keys with its own frozen hosts; none named is the first, an unknown one nothing", async () => {
    const added = await addAccount(ID, typed('mara@two.example', 'two.example', 'pw-two'))
    const account = added.ok ? added.account : ''
    const scope = fetchScope(source)
    const first = scope.account?.(undefined)
    expect(first?.key?.('MAIL_PASSWORD')).toBe('pw-one')
    expect(scope.account?.('1')?.key?.('IMAP_SERVER')).toBe('imap.one.example')
    const second = scope.account?.(account)
    expect(second?.key?.('MAIL_PASSWORD')).toBe('pw-two')
    expect(second?.key?.('IMAP_SERVER')).toBe('imap.two.example')
    expect(second?.hosts?.('MAIL_PASSWORD')).toEqual(['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'])
    expect(second?.secret?.('MAIL_PASSWORD')).toBe(true)
    expect(second?.secret?.('IMAP_SERVER')).toBe(false)
    expect(scope.account?.('zzzzzzzz')).toBeUndefined()
  })

  it('removes an account: its keys leave the keychain and the settings, the others stay', async () => {
    const added = await addAccount(ID, typed('mara@two.example', 'two.example', 'pw-two'))
    const account = added.ok ? added.account : ''
    const holderId = accountHolderId(ID, account)
    removeAccount(ID, account)
    expect(state.secrets.has(`${holderId}:MAIL_PASSWORD`)).toBe(false)
    expect(mail().accounts).toEqual([])
    expect(holder(holderId)).toBeUndefined()
    expect(keyInUse(`${holderId}:MAIL_PASSWORD`)).toBe(false)
    expect(state.secrets.get(`${ID}:MAIL_PASSWORD`)).toBe('pw-one')
    expect(fetchScope(source).account?.(account)).toBeUndefined()
    expect(() => removeAccount(ID, account)).toThrow('not there any more')
  })

  it('removes the first account: the flat keys of the set cleared, the next one becomes the first', async () => {
    const added = await addAccount(ID, typed('mara@two.example', 'two.example', 'pw-two'))
    const account = added.ok ? added.account : ''
    removeAccount(ID, '1')
    expect(state.secrets.has(`${ID}:MAIL_PASSWORD`)).toBe(false)
    expect(mail().keyValues).toBeUndefined()
    expect(mail().keyChecks).toEqual({})
    expect(accountInfos(mail(), MANIFEST).map((a) => a.id)).toEqual([account])
    expect(fetchScope(source).account?.(undefined)?.key?.('MAIL_PASSWORD')).toBe('pw-two')
  })

  it('checks every account again, each with its own keys, its answer kept on its own holder', async () => {
    const added = await addAccount(ID, typed('mara@two.example', 'two.example', 'pw-two'))
    const account = added.ok ? added.account : ''
    state.secrets.set(`${accountHolderId(ID, account)}:MAIL_PASSWORD`, 'wrong')
    state.checked.length = 0
    await checkInstallationKeys(ID)
    expect(state.checked.map((c) => c.MAIL_PASSWORD)).toEqual(['pw-one', 'wrong'])
    expect(mail().keyChecks?.MAIL_PASSWORD?.ok).toBe(true)
    const infos = accountInfos(mail(), MANIFEST)
    expect(infos.map((a) => a.state)).toEqual(['connected', 'refused'])
    expect(infos[1].line).toBe('The server refused the password.')
  })

  it('names no holder `<id>~1`, nor an account of another installation', () => {
    expect(holder(`${ID}~1`)).toBeUndefined()
    expect(holder('other~abcdefgh')).toBeUndefined()
    expect(keyInUse(`${ID}~abcdefgh:MAIL_PASSWORD`)).toBe(false)
  })

  describe('checked again in the background', () => {
    const away = { ok: false, key: 'IMAP_SERVER', line: 'No server named imap.one.example.' }
    const first = () => accountInfos(mail(), MANIFEST)[0]
    const checks = (keyChecks: AppInstallation['keyChecks']) => {
      state.settings = { ...state.settings, apps: [{ ...mail(), keyChecks }] }
    }

    it('saves a refusal blaming a plain key after a check that passed (a site with no service there any more)', async () => {
      state.answer = { ok: false, key: 'IMAP_SERVER', line: 'No IMAP here any more.' }
      await checkInstallationKeys(ID)
      expect(first()).toMatchObject({ state: 'refused', line: 'No IMAP here any more.' })
    })

    it('keeps a mailbox connected when its server cannot be reached (away: Renshi started offline)', async () => {
      state.answer = { ...away, away: true }
      await checkInstallationKeys(ID)
      expect(mail().keyChecks?.MAIL_PASSWORD).toEqual({ ok: true, user: 'sam@one.example' })
      expect(first().state).toBe('connected')
    })

    it('says a server away when the mailbox never connected, or was refused already', async () => {
      checks(undefined)
      state.answer = { ...away, away: true }
      await checkInstallationKeys(ID)
      expect(first()).toMatchObject({ state: 'refused', line: away.line })
      checks({ MAIL_PASSWORD: { ok: false, key: 'MAIL_PASSWORD', line: 'The server refused the password.' } })
      await checkInstallationKeys(ID)
      expect(first()).toMatchObject({ state: 'refused', line: away.line })
    })

    it('still refuses a server away in Add mailbox (a dialog is strict)', async () => {
      state.answer = { ...away, away: true }
      const added = await addAccount(ID, typed('mara@two.example', 'two.example', 'pw-two'))
      expect(added).toMatchObject({ ok: false, refused: ['IMAP_SERVER'] })
    })

    it('keeps the last state when the check could not run (offline: it threw)', async () => {
      state.answer = undefined
      state.throws = true
      await checkInstallationKeys(ID)
      expect(mail().keyChecks?.MAIL_PASSWORD).toEqual({ ok: true, user: 'sam@one.example' })
      expect(first().state).toBe('connected')
    })

    it('still says a password that stopped working was refused', async () => {
      state.answer = { ok: false, key: 'MAIL_PASSWORD', line: 'The server refused the password.' }
      await checkInstallationKeys(ID)
      expect(first()).toMatchObject({ state: 'refused', line: 'The server refused the password.' })
    })

    it('says a server refused when the mailbox never connected, or was refused already', async () => {
      checks(undefined)
      state.answer = away
      await checkInstallationKeys(ID)
      expect(first()).toMatchObject({ state: 'refused', line: away.line })
      checks({ MAIL_PASSWORD: { ok: false, line: 'The server refused the password.' } })
      await checkInstallationKeys(ID)
      expect(first()).toMatchObject({ state: 'refused', line: away.line })
    })

    it('heals a refused mailbox once the check passes', async () => {
      checks({ MAIL_PASSWORD: away })
      await checkInstallationKeys(ID)
      expect(first().state).toBe('connected')
    })

    it('saves a refusal that names no key, after a check that passed', async () => {
      state.answer = { ok: false, line: 'Refused.' }
      await checkInstallationKeys(ID)
      expect(mail().keyChecks?.MAIL_PASSWORD).toMatchObject({ ok: false, line: 'Refused.' })
      expect(first().state).toBe('refused')
    })
  })
})
