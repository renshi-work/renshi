import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROVIDER_IDS } from '../../../agents/shared'
import type { AgentProfile } from '../../../../shared/core/profiles'
import type { AppConnectorDef, AppManifest } from '../../shared'

// Every file read goes through these: an agent's own configuration (~/.claude.json, config.toml, mcp-config.json) and
// what Claude Code reported (agent-mcp-servers.json).
const fs = vi.hoisted(() => ({ existsSync: vi.fn(() => false), readFileSync: vi.fn(() => '{}') }))
vi.mock('node:fs', async (actual) => ({ ...(await actual<object>()), ...fs }))
vi.mock('../electron', () => ({ userData: () => '/nowhere' }))
const apps = vi.hoisted(() => ({ installed: [{ id: 'i1', app: 'vqa/linear', name: 'Linear' }] as Record<string, unknown>[] }))
vi.mock('../host', () => ({ agentEnv: () => ({}), getSettings: () => ({ apps: apps.installed, appPreviews: {} }) }))
vi.mock('./connector', () => ({
  connectorDef: (found: { app: string }) => (found.app === 'vqa/odoo' ? { url: 'https://acme.odoo.com/mcp' } : undefined),
  holderConnectorDef: () => holders.def
}))
// A holder's manifest, keys and connector, set per test.
const holders = vi.hoisted(() => ({
  manifest: undefined as AppManifest | undefined,
  keys: {} as Record<string, string>,
  def: undefined as AppConnectorDef | undefined
}))
vi.mock('../keys/holders', () => ({
  holderManifest: () => holders.manifest,
  holderScope: () => ({ key: (name: string) => holders.keys[name] }),
  sourceHolder: () => undefined
}))

const { agentConnectors, agentFileServers, chatApps, chatConnectors, holderSites, ownServer } = await import('./agent-connectors')

const qa = { id: 'builtin:qa', name: 'QA', instructions: '', tools: { browser: true, results: true, artifacts: true } } as AgentProfile

beforeEach(() => {
  fs.existsSync.mockClear()
  fs.readFileSync.mockClear()
})

describe('chatConnectors', () => {
  it("with no app holding a key and no preview connected, reads none of the agent's files", () => {
    for (const provider of PROVIDER_IDS) expect(chatConnectors(provider, qa, '', 's1', {})).toEqual({ servers: [], exclude: [] })
    expect(fs.existsSync).not.toHaveBeenCalled()
    expect(fs.readFileSync).not.toHaveBeenCalled()
  })

  it('gives no server for an installation whose service has no MCP server, and keeps one that is unreachable', () => {
    const odoo = (id: string, error: string) => ({ id, app: 'vqa/odoo', name: `Odoo ${id}`, keys: ['ODOO_API_KEY'], connector: { error } })
    apps.installed = [odoo('a', 'missing'), odoo('b', 'unreachable')]
    expect(chatConnectors('deepseek', qa, 'http://x', 's1', {}).servers.map((s) => s.installationId)).toEqual(['b'])
  })
})

describe('chatApps', () => {
  it('lists the installed apps with a connector and its keys, with the agent’s own when it has one', () => {
    const odoo = { app: 'vqa/odoo', name: 'Odoo', keys: ['ODOO_API_KEY'] }
    apps.installed = [{ ...odoo, id: 'a', connector: { error: 'refused' } }, { ...odoo, id: 'no-key', keys: [] }, { id: 'no-mcp', app: 'x/y', name: 'Y', keys: ['K'] }]
    expect(chatApps('deepseek', qa, {})).toEqual([{ id: 'a', label: 'Odoo', service: 'Odoo', error: 'refused' }])
    fs.existsSync.mockReturnValue(true)
    fs.readFileSync.mockReturnValue('[mcp_servers.erp]\nurl = "https://acme.odoo.com/mcp"\n')
    expect(chatApps('codex', qa, {})[0].own).toEqual({ name: 'erp' })
    expect(chatApps('codex', { ...qa, id: 'none' }, {})).toEqual([])
    fs.existsSync.mockReturnValue(false)
    fs.readFileSync.mockReturnValue('{}')
  })
})

describe('agentFileServers', () => {
  it('reads each agent’s file where its own environment says, without what is turned off there', () => {
    const at = { CLAUDE_CONFIG_DIR: '/moved/claude', CODEX_HOME: '/moved/codex', COPILOT_HOME: '/moved/copilot' }
    const files: Record<string, string> = {
      '/moved/claude/.claude.json': '{"mcpServers":{"a":{}}}',
      '/moved/codex/config.toml': '[mcp_servers.b]\ncommand = "x"\n[mcp_servers.off]\nenabled = false\n',
      '/moved/copilot/mcp-config.json': '{"mcpServers":{"c":{}}}'
    }
    const path = (p: string) => p.replaceAll('\\', '/')
    fs.existsSync.mockImplementation(((p: string) => path(p) in files) as () => boolean)
    fs.readFileSync.mockImplementation(((p: string) => files[path(p)]) as () => string)
    expect(PROVIDER_IDS.map((provider) => agentFileServers(provider, at).map((s) => s.name))).toEqual([['a'], ['b'], ['c'], []])
    expect(PROVIDER_IDS.flatMap((provider) => agentFileServers(provider, {}))).toEqual([])
  })
})

describe('ownServer', () => {
  // Codex's config.toml with the servers given; every other file is missing.
  const codex = (toml: string) => {
    fs.existsSync.mockImplementation(((path: string) => path.endsWith('config.toml')) as () => boolean)
    fs.readFileSync.mockImplementation(((path: string) => (path.endsWith('config.toml') ? toml : '{}')) as () => string)
  }
  const odoo = { url: '{{ODOO_SITE}}/mcp' }
  const acme = (name: string) => (name === 'ODOO_SITE' ? 'https://acme.odoo.com' : undefined)

  it("matches an Odoo on the installation's site by its host only", () => {
    codex('[mcp_servers.erp]\nurl = "https://acme.odoo.com/mcp"\n')
    expect(ownServer('codex', odoo, {}, acme)?.name).toBe('erp')
    codex('[mcp_servers.odoo]\nurl = "https://globex.odoo.com/mcp"\n')
    expect(ownServer('codex', odoo, {}, acme)).toBeUndefined()
    codex('[mcp_servers.odoo]\ncommand = "npx"\n')
    expect(ownServer('codex', odoo, {}, acme)).toBeUndefined()
  })

  it('matches nothing while the site is not entered', () => {
    codex('[mcp_servers.erp]\nurl = "https://acme.odoo.com/mcp"\n')
    expect(ownServer('codex', odoo, {}, () => undefined)).toBeUndefined()
    expect(ownServer('codex', odoo, {})).toBeUndefined()
  })

  it("keeps matching a fixed url by host or by the service's name", () => {
    const linear = { url: 'https://mcp.linear.app/mcp' }
    codex('[mcp_servers.tracker]\nurl = "https://mcp.linear.app/sse"\n')
    expect(ownServer('codex', linear, {})?.name).toBe('tracker')
    codex('[mcp_servers.linear]\ncommand = "npx"\n')
    expect(ownServer('codex', linear, {})?.name).toBe('linear')
  })
})

describe('holderSites', () => {
  const odoo: AppManifest = {
    name: 'Odoo Project',
    keys: [
      { name: 'ODOO_SITE', format: 'site', secret: false },
      { name: 'ODOO_API_KEY', hosts: ['{{ODOO_SITE}}'] }
    ],
    mcp: { url: '{{ODOO_SITE}}/mcp' }
  }

  beforeEach(() => {
    holders.manifest = odoo
    holders.def = odoo.mcp
    holders.keys = { ODOO_SITE: 'https://acme.odoo.com/odoo/web', ODOO_API_KEY: 's3cret' }
  })

  it("gives a site key's origin, and never a secret key", () => {
    expect(holderSites('h')('ODOO_SITE')).toBe('https://acme.odoo.com')
    expect(holderSites('h')('ODOO_API_KEY')).toBeUndefined()
    holders.keys = { ODOO_SITE: '' }
    expect(holderSites('h')('ODOO_SITE')).toBeUndefined()
  })

  it("finds an agent's own server on the installation's Odoo", () => {
    fs.existsSync.mockImplementation(((path: string) => path.endsWith('config.toml')) as () => boolean)
    fs.readFileSync.mockImplementation(((path: string) => (path.endsWith('config.toml') ? '[mcp_servers.erp]\nurl = "https://acme.odoo.com/mcp"\n' : '{}')) as () => string)
    expect(agentConnectors('h').codex).toEqual({ name: 'erp', from: "Codex's settings" })
  })
})
