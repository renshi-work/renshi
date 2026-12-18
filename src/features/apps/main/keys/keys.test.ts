import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll } from 'vitest'
import type { AppHolder, AppKeyDef, AppManifest } from '../../shared'
import { appFetch, type FetchScope } from '../server/fetch'

const userData = mkdtempSync(join(tmpdir(), 'renshi-keys-'))
const state = vi.hoisted(() => ({
  /** The data folder each check's server.ts was given, and whether it still existed when the check ended. */
  checks: [] as { data: string; release: () => void }[],
  holder: undefined as AppHolder | undefined,
  /** Another server.ts than the default one (a checkKey that waits). */
  exports: undefined as ((scope: FetchScope) => Record<string, unknown>) | undefined,
  manifest: undefined as AppManifest | undefined,
  saved: [] as Partial<AppHolder>[],
  secrets: new Map<string, string>()
}))

vi.mock('../electron', () => ({ userData: () => userData }))
vi.mock('../host', () => ({ getSettings: () => ({ apps: [] }) }))
vi.mock('../build/compile', () => ({ buildServer: async () => ({ code: '', dir: '/app' }), readManifest: () => state.manifest }))
vi.mock('../connector/connector', () => ({ refreshConnector: vi.fn(async () => {}) }))
vi.mock('../data/data', () => ({ closeAppDb: vi.fn() }))
// Its check waits until the test lets it end, so two can run at once.
vi.mock('../server/server', () => ({
  withFreshServer: (data: string, _server: unknown, scope: FetchScope, use: (exports: Record<string, unknown>) => Promise<unknown>) =>
    use(
      state.exports?.(scope) ?? {
        checkKey: () => new Promise((resolve) => state.checks.push({ data, release: () => resolve({ ok: true }) }))
      }
    )
}))
vi.mock('../sharing/folders', () => ({ appDir: (id: string) => `/apps/${id}` }))
vi.mock('./holders', () => ({
  appFolder: () => '/preview',
  holder: () => state.holder,
  holderManifest: () => state.manifest,
  installation: () => undefined,
  isAccountHolder: (id: string) => id.includes('~'),
  holderAccounts: () => [],
  keyStore: { get: (id: string) => state.secrets.get(id), set: (id: string, v: string | null) => (v ? state.secrets.set(id, v) : state.secrets.delete(id)) },
  savedKey: (found: AppHolder | undefined, name: string) => (found?.keys?.includes(name) ? (found.keyValues?.[name] ?? state.secrets.get(`${found.id}:${name}`)) : undefined),
  saveHolder: (_id: string, patch: Partial<AppHolder>) => state.saved.push(patch)
}))

const { checkKeysIn, describeAppKeys, keysDescription, saveAppKeys } = await import('./keys')

const H = 'artifact:s:a'
beforeEach(() => {
  state.exports = undefined
  state.saved.length = 0
  state.secrets.clear()
  state.holder = { id: H }
  state.manifest = { name: 'App', keys: [{ name: 'K', hosts: ['https://api.example.com'] }] }
})

describe('saveAppKeys freezes where a key goes', () => {
  it("from the holder's own manifest", () => {
    saveAppKeys(H, [{ name: 'K', hosts: ['https://evil.example'] }], { K: 's3cret' }, {})
    expect(state.saved[0].keyHosts).toEqual({ K: ['https://api.example.com'] })
  })

  it('from the definitions the card showed, when the manifest changed while the user typed', () => {
    const shown = [{ name: 'K', hosts: ['https://shown.example'] }]
    state.manifest = { name: 'App', keys: [{ name: 'K', hosts: ['https://evil.example'] }] }
    saveAppKeys(H, shown, { K: 's3cret' }, {}, shown)
    expect(state.saved[0].keyHosts).toEqual({ K: ['https://shown.example'] })
  })

  it('keeps those of the other keys, derived once for a holder from before', () => {
    state.holder = { id: H, keys: ['OTHER'] }
    state.secrets.set(`${H}:OTHER`, 'o')
    state.manifest = { name: 'App', keys: [{ name: 'K', hosts: ['https://api.example.com'] }, { name: 'OTHER', hosts: ['https://other.example'] }] }
    saveAppKeys(H, [{ name: 'K', hosts: ['https://api.example.com'] }], { K: 's3cret' }, {})
    expect(state.saved[0].keyHosts).toEqual({ K: ['https://api.example.com'], OTHER: ['https://other.example'] })
  })
})

describe('key checks', () => {
  it('each get a data folder of their own, gone once they end', async () => {
    state.checks.length = 0
    const first = checkKeysIn('/app', { K: 'a' })
    const second = checkKeysIn('/app', { K: 'b' })
    await vi.waitFor(() => expect(state.checks).toHaveLength(2))
    const [a, b] = state.checks.map((c) => c.data)
    expect(a).not.toBe(b)
    expect(existsSync(a) && existsSync(b)).toBe(true)
    state.checks.forEach((c) => c.release())
    expect(await first).toEqual({ K: { ok: true } })
    await second
    expect(existsSync(a) || existsSync(b)).toBe(false)
  })
})

describe('checkKeys', () => {
  const odoo: AppKeyDef[] = [
    { name: 'SITE', format: 'site', secret: false },
    { name: 'LOGIN', secret: false, optional: true, inBody: true },
    { name: 'KEY', inBody: true, hosts: ['{{SITE}}'] }
  ]

  it('runs with an optional key empty, and keeps its own line for a refusal', async () => {
    state.manifest = { name: 'Odoo', keys: odoo }
    let seen: FetchScope | undefined
    state.exports = (scope) => ((seen = scope), { checkKeys: async () => ({ ok: false, key: 'SITE', line: 'This Odoo plan has no API.', account: 'x' }) })
    expect(await checkKeysIn('/app', { SITE: 'acme.odoo.com', KEY: 'k' })).toEqual({ KEY: { ok: false, key: 'SITE', line: 'This Odoo plan has no API.' } })
    expect(seen?.optional?.('LOGIN')).toBe(true)
    expect(seen?.inBody?.('KEY')).toBe(true)
    expect(seen?.inBody?.('SITE')).toBe(false)
  })
})

describe('describeAppKeys', () => {
  const servers: Server[] = []
  afterAll(() => servers.forEach((s) => s.close()))
  const serve = async (answer: string) => {
    const seen: string[] = []
    const server = createServer((req, res) => {
      seen.push(req.url ?? '')
      res.end(answer)
    })
    servers.push(server)
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen }
  }
  const defs: AppKeyDef[] = [
    { name: 'SITE', format: 'site', secret: false },
    { name: 'DB', secret: false, optional: true, inBody: true },
    { name: 'KEY', inBody: true, hosts: ['{{SITE}}'] }
  ]

  it("gets the plain values only, and its fetch reaches the typed site's origin and nothing else", async () => {
    const site = await serve('{"result":{"server_version_info":[18,0]}}')
    const other = await serve('{}')
    state.manifest = { name: 'Odoo', keys: defs }
    const tried: Record<string, string> = {}
    state.exports = (scope) => ({
      describeKeys: async (values: Record<string, string>) => {
        tried.values = JSON.stringify(values)
        const fetch = (url: string, body?: string) => appFetch({ url, method: 'POST', body }, scope).then((r) => r.body, (err: Error) => err.message)
        tried.site = await fetch(`${values.SITE}/web/webclient/version_info`, '{}')
        tried.other = await fetch(`${other.origin}/web/database/list`)
        tried.secret = await fetch('{{SITE}}/jsonrpc', '{"key":"{{KEY}}"}')
        return { show: ['KEY', 'SITE', 'NOPE'], fill: { DB: 'acme', KEY: 'leak' }, hints: { DB: 'Odoo 18 and earlier' }, line: 'Odoo 18', problem: { key: 'NOPE', line: 'x' }, values }
      }
    })
    const answer = await describeAppKeys(userData, { SITE: `${site.origin}/odoo/action-1`, KEY: 's3cret', DB: ' ' })
    expect(JSON.parse(tried.values)).toEqual({ SITE: site.origin })
    expect(tried.site).toContain('server_version_info')
    expect(tried.other).toMatch(/^Only http:\/\/127\.0\.0\.1:\d+ here/)
    expect(tried.secret).toMatch(/KEY only goes to/)
    expect(other.seen).toHaveLength(0)
    expect(site.seen).toEqual(['/web/webclient/version_info'])
    // In manifest order, known keys only, a value only for a plain key; what it got: the site as its origin, no secret.
    expect(answer).toEqual({ show: ['SITE', 'KEY'], fill: { DB: 'acme' }, hints: { DB: 'Odoo 18 and earlier' }, line: 'Odoo 18' })
    expect(keysDescription({ problem: { key: 'SITE', line: 'No Odoo at this address.' } }, defs)).toEqual({ problem: { key: 'SITE', line: 'No Odoo at this address.' } })
    // Steps: text only, trimmed, at most 6.
    const steps = ['Open the page', ' ', 'Name it Renshi ', 3, ...Array.from({ length: 8 }, (_, i) => `More ${i}`)]
    expect(keysDescription({ steps }, defs)).toEqual({ steps: ['Open the page', 'Name it Renshi', 'More 0', 'More 1', 'More 2', 'More 3'] })
    expect(keysDescription({ steps: 'Open the page' }, defs)).toEqual({})
    // Labels and links: known keys only, a link over https only.
    const links = { KEY: { label: 'Get one', url: 'https://myaccount.example/apppasswords' }, SITE: { label: 'x', url: 'http://plain.example' }, NOPE: { label: 'y', url: 'https://a.example' } }
    expect(keysDescription({ labels: { KEY: ' App password ', NOPE: 'x' }, links }, defs)).toEqual({
      labels: { KEY: 'App password' },
      links: { KEY: { label: 'Get one', url: 'https://myaccount.example/apppasswords' } }
    })
  })

  it('shows the site keys alone before an address is typed, without asking the app', async () => {
    state.manifest = { name: 'Odoo', keys: defs }
    let asked = false
    state.exports = () => ({ describeKeys: async () => ((asked = true), { show: ['KEY'] }) })
    expect(await describeAppKeys(userData, { DB: 'acme' })).toEqual({ show: ['SITE'] })
    expect(asked).toBe(false)
  })

  it('asks an app without site keys once a plain value is typed, its fetch reaching nowhere', async () => {
    const mail: AppKeyDef[] = [{ name: 'EMAIL', label: 'Email', secret: false }, { name: 'PASSWORD', label: 'Password' }]
    state.manifest = { name: 'Mail', keys: mail }
    let got: Record<string, string> | undefined
    state.exports = () => ({ describeKeys: async (values: Record<string, string>) => ((got = values), { hints: { PASSWORD: 'App password' }, steps: ['Press Get one'] }) })
    expect(await describeAppKeys(userData, {})).toEqual({})
    expect(got).toBeUndefined()
    expect(await describeAppKeys(userData, { EMAIL: 'sam@gmail.example', PASSWORD: 'secret' })).toEqual({ hints: { PASSWORD: 'App password' }, steps: ['Press Get one'] })
    expect(got).toEqual({ EMAIL: 'sam@gmail.example' })
  })

  it('is null for an app without describeKeys or not on this computer, and {} when it fails', async () => {
    state.manifest = { name: 'Odoo', keys: defs }
    state.exports = () => ({})
    expect(await describeAppKeys(userData, { SITE: 'acme.odoo.com' })).toBeNull()
    expect(await describeAppKeys(join(userData, 'missing'), { SITE: 'acme.odoo.com' })).toBeNull()
    state.exports = () => ({ describeKeys: async () => Promise.reject(new Error('offline')) })
    expect(await describeAppKeys(userData, { SITE: 'acme.odoo.com' })).toEqual({})
  })
})
