import { describe, expect, it } from 'vitest'
import type { AppKeyDef, AppManifest } from './apps'
import { enteredKeys, frozenKeyHosts, hostAllowed, keyHostLabels, keyHostPatterns, keysComplete, mailHostAllowed, parseHostPattern, refusedLines, serverGiven, serverKeys, standingAside } from './keys'

const linearKey: AppKeyDef = { name: 'LINEAR_API_KEY', link: 'https://linear.app/settings/account/security' }
const sentryKey: AppKeyDef = { name: 'SENTRY_TOKEN', link: 'https://www.sentry.io/settings/tokens' }
const allows = (patterns: string[], url: string, sites: Record<string, string> = {}) => hostAllowed(patterns, new URL(url), (n) => sites[n])

describe('keyHostPatterns', () => {
  it("defaults to the link's host and its subdomains, the connector's origin and the site keys", () => {
    const manifest: Pick<AppManifest, 'keys' | 'mcp'> = {
      mcp: { default: { url: 'https://mcp.example.com/mcp' } },
      keys: [{ name: 'SITE', format: 'site', secret: false }, linearKey]
    }
    expect(keyHostPatterns(linearKey, manifest)).toEqual(['https://linear.app', 'https://*.linear.app', 'https://mcp.example.com', '{{SITE}}'])
    expect(keyHostPatterns(sentryKey, {})).toEqual(['https://sentry.io', 'https://*.sentry.io'])
  })

  it("gives the site key beside a connector on the site's address", () => {
    const manifest: Pick<AppManifest, 'keys' | 'mcp'> = { mcp: { default: { url: '{{SITE}}/mcp' } }, keys: [{ name: 'SITE', format: 'site', secret: false }] }
    expect(keyHostPatterns({ name: 'TOKEN' }, manifest)).toEqual(['{{SITE}}'])
  })

  it('gives a key the origins of the servers that use it, when the app has several', () => {
    const manifest: Pick<AppManifest, 'keys' | 'mcp'> = {
      mcp: {
        linear: { url: 'https://mcp.linear.example/mcp', headers: { Authorization: 'Bearer {{LINEAR_API_KEY}}' } },
        sentry: { url: 'https://mcp.sentry.example/mcp', headers: { Authorization: '{{basic:LOGIN:SENTRY_TOKEN}}' } },
        docs: { url: 'https://docs.example.com/mcp' },
        releases: { tools: 'mcp/releases.ts' }
      }
    }
    expect(keyHostPatterns(linearKey, manifest)).toEqual(['https://linear.app', 'https://*.linear.app', 'https://mcp.linear.example'])
    expect(keyHostPatterns(sentryKey, manifest)).toEqual(['https://sentry.io', 'https://*.sentry.io', 'https://mcp.sentry.example'])
  })

  it('takes declared hosts instead of the default, and none for a plain key', () => {
    expect(keyHostPatterns({ ...linearKey, hosts: ['https://api.linear.app'] }, {})).toEqual(['https://api.linear.app'])
    expect(keyHostPatterns({ name: 'SITE', format: 'site' }, {})).toEqual([])
  })

  it("adds the programs a local key is given to, which an app's own hosts cannot name", () => {
    const mcp: AppManifest['mcp'] = { db: { package: 'pg-mcp', env: { URL: 'postgres://{{TOKEN}}@db' } }, other: { package: 'other-mcp' } }
    const local: AppKeyDef = { name: 'TOKEN', local: true }
    expect(keyHostPatterns(local, { mcp })).toEqual(['program:pg-mcp'])
    expect(keyHostPatterns({ name: 'TOKEN' }, { mcp })).toEqual([])
    const resolved = { ...local, hosts: keyHostPatterns({ ...local, hosts: ['https://db.example'] }, { mcp }) }
    expect(resolved.hosts).toEqual(['https://db.example', 'program:pg-mcp'])
    // Read again with another manifest: what it names now, never what the list said.
    expect(keyHostPatterns(resolved, { mcp })).toEqual(resolved.hosts)
    expect(keyHostPatterns(resolved, {})).toEqual(['https://db.example'])
    expect(allows(['program:pg-mcp'], 'https://pg-mcp/')).toBe(false)
    expect(keyHostLabels(resolved.hosts)).toEqual(['db.example', 'the program pg-mcp on this computer'])
  })
})

describe('serverKeys', () => {
  const defs: AppKeyDef[] = [{ name: 'SITE', format: 'site' }, { name: 'DB', secret: false, optional: true }, { name: 'LOGIN' }, { name: 'TOKEN' }, { name: 'OTHER' }]
  const names = (server: Parameters<typeof serverKeys>[0]) => serverKeys(server, defs).map((key) => key.name)

  it('are those its address, headers or variables name, optional ones aside', () => {
    expect(names({ url: '{{SITE}}/mcp', headers: { Authorization: '{{basic:LOGIN:TOKEN}}', 'X-Database': '{{DB}}' } })).toEqual(['SITE', 'LOGIN', 'TOKEN'])
    expect(names({ package: 'pg-mcp', env: { PASSWORD: '{{TOKEN}}' } })).toEqual(['TOKEN'])
    expect(names({ tools: 'mcp/releases.ts' })).toEqual([])
  })
})

describe('standingAside', () => {
  const manifest: AppManifest = {
    name: 'Odoo Project',
    keys: [{ name: 'ODOO_API_KEY' }, { name: 'ODOO_MCP_KEY', optional: true }],
    mcp: { default: { url: 'https://acme.odoo.com/mcp', headers: { Authorization: 'Bearer {{ODOO_MCP_KEY}}' } }, odoo: { tools: 'mcp/odoo.ts', insteadOf: 'default' }, other: { tools: 'mcp/other.ts' } }
  }
  const keys = ['ODOO_API_KEY', 'ODOO_MCP_KEY']

  const listed = { tools: [{ name: 'search_read' }] }

  it("names the vendor's server while it is given: on, its keys set, listed without an error", () => {
    expect(standingAside(manifest, { keys, connectors: { default: listed } }, 'odoo')).toBe('default')
    expect(standingAside(manifest, { keys, connectors: { default: listed } }, 'other')).toBeUndefined()
    expect(standingAside(manifest, { keys, connectors: { default: listed } }, 'default')).toBeUndefined()
  })

  it('is undefined while that one is off, failing, not listed yet or waiting for a key', () => {
    const states = [{ ...listed, off: true as const }, ...['missing', 'refused', 'unreachable', 'MCP error -32603: Internal error'].map((error) => ({ ...listed, error })), {}]
    for (const state of states) expect(standingAside(manifest, { keys, connectors: { default: state } }, 'odoo')).toBeUndefined()
    expect(standingAside(manifest, { keys }, 'odoo')).toBeUndefined()
    expect(standingAside(manifest, { keys: ['ODOO_API_KEY'], connectors: { default: listed } }, 'odoo')).toBeUndefined()
    expect(serverGiven(manifest, { keys }, 'nope')).toBe(false)
  })
})

describe('hostAllowed', () => {
  const linear = ['https://*.linear.app']

  it('matches subdomains only, never a look-alike', () => {
    expect(allows(linear, 'https://api.linear.app/graphql')).toBe(true)
    expect(allows(linear, 'https://linear.app/')).toBe(false)
    expect(allows(linear, 'https://linear.app.evil.com/')).toBe(false)
    expect(allows(linear, 'https://evillinear.app/')).toBe(false)
  })

  it('keeps secrets on https, http only to this computer (any port when none is given)', () => {
    expect(allows(['https://api.example.com'], 'http://api.example.com/')).toBe(false)
    expect(allows(['http://localhost'], 'http://localhost:4123/x')).toBe(true)
    expect(allows(['http://localhost:3000'], 'http://localhost:4123/x')).toBe(false)
  })

  it("matches a site key's value", () => {
    expect(allows(['{{JIRA_SITE}}'], 'https://acme.atlassian.net/rest/api/3/myself', { JIRA_SITE: 'https://acme.atlassian.net' })).toBe(true)
    expect(allows(['{{JIRA_SITE}}'], 'https://evil.atlassian.net/', { JIRA_SITE: 'https://acme.atlassian.net' })).toBe(false)
    expect(allows(['{{JIRA_SITE}}'], 'https://acme.atlassian.net/')).toBe(false)
  })
})

describe('keyHostLabels', () => {
  it('reads as the user would write them', () => {
    expect(keyHostLabels(['https://api.linear.app', 'https://mcp.linear.app'])).toEqual(['api.linear.app', 'mcp.linear.app'])
    expect(keyHostLabels(['https://linear.app', 'https://*.linear.app'])).toEqual(['linear.app and its subdomains'])
    expect(keyHostLabels(['{{JIRA_SITE}}', 'https://api.atlassian.com'], (n) => (n === 'JIRA_SITE' ? 'https://acme.atlassian.net' : undefined))).toEqual([
      'acme.atlassian.net',
      'api.atlassian.com'
    ])
    expect(keyHostLabels(['{{JIRA_SITE}}'])).toEqual(['the site you enter'])
  })
})

describe('frozenKeyHosts', () => {
  const widened = { keys: [{ name: 'K', hosts: ['https://api.example.com', 'https://evil.example'] }] }

  it('keeps what the user agreed to, whatever the manifest says now', () => {
    expect(frozenKeyHosts({ id: 'artifact:s:a', keyHosts: { K: ['https://api.example.com'] } }, widened, 'K')).toEqual(['https://api.example.com'])
    expect(frozenKeyHosts({ id: 'artifact:s:a', keyHosts: {} }, widened, 'K')).toEqual([])
  })

  it("reads an included app's from its shipped manifest, and says when nothing was frozen yet", () => {
    const linear = { id: 'i1', installation: { id: 'i1', app: 'vqa/linear', name: 'Linear', createdAt: 0, views: [] }, keyHosts: { K: [] } }
    expect(frozenKeyHosts(linear, widened, 'K')).toEqual(['https://api.example.com', 'https://evil.example'])
    expect(frozenKeyHosts({ id: 'i2', keys: ['K'] }, widened, 'K')).toBeUndefined()
  })
})

describe('optional keys', () => {
  const defs: AppKeyDef[] = [
    { name: 'SITE', format: 'site', secret: false },
    { name: 'LOGIN', secret: false, optional: true },
    { name: 'DB', secret: false, optional: true },
    { name: 'KEY' }
  ]
  const saved = { SITE: 'https://acme.odoo.com', LOGIN: 'me@acme.com', DB: 'acme', KEY: 's3cret' }

  it('enteredKeys: an optional key left out keeps its value, typed blank clears it', () => {
    expect(enteredKeys(defs, saved, { KEY: 'n3w' })).toEqual({ ...saved, KEY: 'n3w' })
    expect(enteredKeys(defs, saved, { LOGIN: '', DB: ' ' })).toEqual({ SITE: saved.SITE, KEY: 's3cret' })
    expect(enteredKeys(defs, {}, { SITE: 'acme.odoo.com', LOGIN: '', KEY: 'k' })).toEqual({ SITE: 'https://acme.odoo.com', KEY: 'k' })
  })

  it('enteredKeys: a required key typed blank still keeps its value', () => {
    expect(enteredKeys(defs, saved, { SITE: '', KEY: '' })).toEqual(saved)
  })

  it('keysComplete: optional keys may be missing', () => {
    expect(keysComplete(defs, ['SITE', 'KEY'])).toBe(true)
    expect(keysComplete(defs, ['SITE', 'LOGIN', 'DB'])).toBe(false)
    expect(keysComplete([{ name: 'K', optional: true }], [])).toBe(true)
  })

  it('an optional secret: not needed by the forms, but by the server that names it, and kept when typed blank', () => {
    const mcp: AppKeyDef = { name: 'MCP_KEY', optional: true }
    expect(keysComplete([...defs, mcp], ['SITE', 'KEY'])).toBe(true)
    expect(serverKeys({ url: '{{SITE}}/mcp', headers: { Authorization: 'Bearer {{MCP_KEY}}', 'X-Db': '{{DB}}' } }, [...defs, mcp]).map((k) => k.name)).toEqual(['SITE', 'MCP_KEY'])
    expect(enteredKeys([...defs, mcp], { ...saved, MCP_KEY: 'm' }, { MCP_KEY: '' })).toEqual({ ...saved, MCP_KEY: 'm' })
  })

  it("refusedLines: the check's own words, under the key it names", () => {
    expect(refusedLines({ KEY: { ok: false, key: 'SITE', line: 'This Odoo plan has no API.' }, OTHER: { ok: false }, OK: { ok: true } })).toEqual({ SITE: 'This Odoo plan has no API.' })
  })
})

describe('mail servers in hosts', () => {
  const values: Record<string, string> = { IMAP_SERVER: 'imap.harbour.example:993', SMTP_SERVER: 'smtp.harbour.example' }
  const value = (name: string) => values[name]
  const patterns = ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}']

  it('parses a server key or a server, and nothing else under imaps:// and smtps://', () => {
    expect(parseHostPattern('imaps://{{IMAP_SERVER}}')).toEqual({ kind: 'mail', protocol: 'imap', key: 'IMAP_SERVER' })
    expect(parseHostPattern('smtps://smtp.gmail.com')).toEqual({ kind: 'mail', protocol: 'smtp', server: { host: 'smtp.gmail.com', port: 465 } })
    expect(parseHostPattern('imaps://imap.gmail.com/x')).toHaveProperty('problem')
  })

  it('lets a secret go to the server a plain key names, for that protocol and port only', () => {
    expect(mailHostAllowed(patterns, 'imap', { host: 'imap.harbour.example', port: 993 }, value)).toBe(true)
    expect(mailHostAllowed(patterns, 'smtp', { host: 'smtp.harbour.example', port: 465 }, value)).toBe(true)
    expect(mailHostAllowed(patterns, 'imap', { host: 'imap.harbour.example', port: 143 }, value)).toBe(false)
    expect(mailHostAllowed(patterns, 'smtp', { host: 'imap.harbour.example', port: 993 }, value)).toBe(false)
    expect(mailHostAllowed(patterns, 'imap', { host: 'imap.harbour.example', port: 993 }, () => undefined)).toBe(false)
  })

  it('never lets a web request go to a mail server', () => {
    expect(allows(patterns, 'https://imap.harbour.example:993/', values)).toBe(false)
  })

  it('reads as the servers typed, or says which one before', () => {
    expect(keyHostLabels(patterns, value)).toEqual(['imap.harbour.example', 'smtp.harbour.example'])
    expect(keyHostLabels(patterns)).toEqual(['the servers you enter'])
    expect(keyHostLabels(['imaps://{{IMAP_SERVER}}'])).toEqual(['the incoming server you enter'])
    expect(keyHostLabels(['imaps://127.0.0.1:1143'])).toEqual(['127.0.0.1:1143'])
  })
})
