import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROVIDER_IDS } from '../../../agents/shared'
import type { AgentProfile } from '../../../../shared/core/profiles'
import type { AppConnectors, AppHolder, AppInstallation, AppManifest, AppPreviewState } from '../../shared'

// Every file read goes through these: an agent's own configuration (~/.claude.json, config.toml, mcp-config.json) and
// what Claude Code reported (agent-mcp-servers.json).
const fs = vi.hoisted(() => ({ existsSync: vi.fn(() => false), readFileSync: vi.fn(() => '{}') }))
vi.mock('node:fs', async (actual) => ({ ...(await actual<object>()), ...fs }))
vi.mock('../electron', () => ({ userData: () => '/nowhere' }))
const apps = vi.hoisted(() => ({ installed: [{ id: 'i1', app: 'x/y', name: 'Y' }] as Record<string, unknown>[], previews: {} as Record<string, AppPreviewState> }))
vi.mock('../host', () => ({
  agentEnv: () => ({}),
  getSettings: () => ({ apps: apps.installed, appPreviews: apps.previews }),
  knownProject: (path: string) => ({ path, git: true })
}))
// A holder's manifest (an installation's by its app, else `manifest`) and keys, set per test.
const holders = vi.hoisted(() => ({
  manifest: undefined as AppManifest | undefined,
  manifests: {} as Record<string, AppManifest>,
  keys: {} as Record<string, string>
}))
vi.mock('../keys/holders', async () => {
  const { appInProject, holderById } = await import('../../shared')
  const settings = () => ({ apps: apps.installed as unknown as AppInstallation[], appPreviews: apps.previews })
  const appOf = (id: string) => settings().apps.find((a) => a.id === id)
  const holderManifest = (id: string) => holders.manifests[appOf(id)?.app ?? ''] ?? holders.manifest
  return {
    appInProject: (found: AppInstallation, project: string) => appInProject(found, project, holderManifest(found.id), undefined),
    holder: (id: string): AppHolder | undefined => holderById(settings(), id),
    holderManifest,
    holderName: (id: string) => appOf(id)?.name ?? holderManifest(id)?.name,
    holderScope: () => ({ key: (name: string) => holders.keys[name] }),
    sourceHolder: ({ sessionId, artifactId }: { sessionId: string; artifactId: string }) => holderById(settings(), `artifact:${sessionId}:${artifactId}`),
    saveHolder: vi.fn()
  }
})

const { agentConnectors, agentFileServers, chatApps, chatConnectors, connectorServerName, holderSites, ownServer, toolNameMax } = await import('./agent-connectors')

const desk: AppManifest['mcp'] = {
  linear: { url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer {{LINEAR}}' }, about: 'The tickets of the next release' },
  releases: { tools: 'mcp/releases.ts', always: true },
  sentry: { url: 'https://mcp.sentry.dev/mcp', headers: { Authorization: 'Bearer {{SENTRY}}' } },
  docs: { url: 'https://docs.example.com/mcp' }
}
const qa = { id: 'builtin:qa', name: 'QA', instructions: '' } as AgentProfile

beforeEach(() => {
  fs.existsSync.mockClear()
  fs.readFileSync.mockClear()
  apps.previews = {}
  holders.manifest = undefined
  holders.manifests = {
    'vqa/odoo': { name: 'Odoo', keys: [{ name: 'ODOO_API_KEY' }], mcp: { default: { url: 'https://acme.odoo.com/mcp', headers: { Authorization: 'Bearer {{ODOO_API_KEY}}' } } } },
    'you/desk': { name: 'Release desk', keys: [{ name: 'LINEAR' }, { name: 'SENTRY' }], mcp: desk }
  }
})

describe('chatConnectors', () => {
  it("with no app holding a key and no preview connected, reads none of the agent's files", () => {
    for (const provider of PROVIDER_IDS) expect(chatConnectors(provider, qa, '', { id: 's1', project: '/p' }, {})).toEqual({ servers: [], exclude: [] })
    expect(fs.existsSync).not.toHaveBeenCalled()
    expect(fs.readFileSync).not.toHaveBeenCalled()
  })

  it('gives no server for an installation whose service has no MCP server, and keeps one that is unreachable', () => {
    const odoo = (id: string, error: string) => ({ id, app: 'vqa/odoo', name: `Odoo ${id}`, keys: ['ODOO_API_KEY'], connector: { error } })
    apps.installed = [odoo('a', 'missing'), odoo('b', 'unreachable')]
    expect(chatConnectors('deepseek', qa, 'http://x', { id: 's1', project: '/p' }, {}).servers.map((s) => s.installationId)).toEqual(['b'])
  })
})

describe('an app that only lives in sessions', () => {
  it('gives its servers in the projects it has a view in', () => {
    holders.manifests['you/desk'].places = ['sessions']
    apps.installed = [{ id: 'd', app: 'you/desk', name: 'Release desk', keys: ['LINEAR'], connectors: { docs: { off: true } }, views: [{ id: 'v', name: 'Desk', path: '', place: 'sessions', projects: ['/p'] }] }]
    const given = (project: string) => [chatConnectors('deepseek', qa, '', { id: 's1', project }, {}).servers.length, chatApps('deepseek', qa, project, {}).length]
    expect(given('/p')).toEqual([2, 2])
    expect(given('/other')).toEqual([0, 0])
  })
})

describe('Testing', () => {
  it('leaves its tools out while it cannot start, the built-in test tools standing in for them', () => {
    holders.manifests['vqa/testing'] = { name: 'Testing', places: ['sessions'], mcp: { tests: { tools: 'mcp/tests.ts' } } }
    const testing = (state: object) => [{ id: 't', app: 'vqa/testing', name: 'Testing', connectors: { tests: state }, views: [{ id: 'v', name: 'Testing', path: '', place: 'sessions' }] }]
    const given = () => chatConnectors('deepseek', qa, '', { id: 's1', project: '/p' }, {}).servers.map((s) => s.server)
    apps.installed = testing({ tools: [{ name: 'run_tests' }] })
    expect(given()).toEqual(['tests'])
    apps.installed = testing({ tools: [], error: 'The build failed.' })
    expect(given()).toEqual([])
  })
})

describe("an app's own tools standing in for a vendor's server", () => {
  const project: AppManifest = {
    name: 'Odoo Project',
    keys: [{ name: 'ODOO_SITE', format: 'site', secret: false }, { name: 'ODOO_API_KEY' }, { name: 'ODOO_MCP_KEY', optional: true }],
    mcp: { default: { url: '{{ODOO_SITE}}/mcp', headers: { Authorization: 'Bearer {{ODOO_MCP_KEY}}' } }, odoo: { tools: 'mcp/odoo.ts', insteadOf: 'default' } }
  }
  const installed = (keys: string[], connectors: object = {}) => [{ id: 'o', app: 'vqa/project', name: 'Odoo Project', keys, connectors }]
  const given = () => [chatConnectors('deepseek', qa, '', { id: 's1', project: '/p' }, {}).servers.map((s) => s.server), chatApps('deepseek', qa, '/p', {}).map((a) => a.server)]
  beforeEach(() => {
    holders.manifests['vqa/project'] = project
  })

  it("gives them while Odoo's server waits for its key, is off, fails or is not listed yet, never both", () => {
    const keys = ['ODOO_SITE', 'ODOO_API_KEY']
    apps.installed = installed(keys)
    expect(given()).toEqual([['odoo'], ['odoo']])
    apps.installed = installed([...keys, 'ODOO_MCP_KEY'], { default: { off: true } })
    expect(given()).toEqual([['odoo'], ['odoo']])
    // Before its first listing, and whatever its error, the chat's list shows the app's tools alone, as the agent gets them.
    apps.installed = installed([...keys, 'ODOO_MCP_KEY'])
    expect(given()).toEqual([['odoo'], ['odoo']])
    for (const error of ['missing', 'refused', 'unreachable', 'MCP error -32603: Internal error']) {
      apps.installed = installed([...keys, 'ODOO_MCP_KEY'], { default: { tools: [{ name: 'ai_tool_search' }], error } })
      expect(given()).toEqual([['odoo'], ['odoo']])
    }
  })

  it("steps aside while Odoo's server is given: on, its keys set, listed without an error", () => {
    const keys = ['ODOO_SITE', 'ODOO_API_KEY', 'ODOO_MCP_KEY']
    apps.installed = installed(keys, { default: { tools: [{ name: 'ai_tool_search', readOnly: true }] }, odoo: { tools: [{ name: 'find_tasks', readOnly: true }] } })
    expect(given()).toEqual([['default'], ['default']])
  })

  it('gives a preview being built one of the two, once listed', () => {
    apps.installed = []
    holders.manifest = project
    const preview = (connectors: AppConnectors) => ({ 'artifact:s1:a1': { sessionId: 's1', artifactId: 'a1', keys: ['ODOO_SITE', 'ODOO_API_KEY', 'ODOO_MCP_KEY'], connectors } })
    const servers = () => chatConnectors('deepseek', qa, '', { id: 's1', project: '/p' }, {}).servers.map((s) => s.server)
    const odoo = { tools: [{ name: 'find_tasks', readOnly: true }] }
    for (const vendor of [undefined, { tools: [], error: 'unreachable' }, { tools: [], error: 'Internal Server Error' }]) {
      apps.previews = preview({ ...(vendor && { default: vendor }), odoo })
      expect(servers()).toEqual(['odoo'])
    }
    apps.previews = preview({ default: { tools: [{ name: 'ai_tool_search' }] }, odoo })
    expect(servers()).toEqual(['default'])
  })
})

describe('an app with several servers', () => {
  const installed = (extra: object = {}) => ({ id: 'd', app: 'you/desk', name: 'Release desk', keys: ['LINEAR'], ...extra })

  it('gives each one that runs, is on and has its keys, an app without keys included, under its own name and address', () => {
    apps.installed = [installed({ connectors: { docs: { off: true } } }), installed({ id: 'e', name: 'Other desk', slug: 'release-desk', keys: undefined })]
    expect(chatConnectors('deepseek', qa, 'http://x', { id: 's1', project: '/p' }, {}).servers).toEqual([
      { installationId: 'd', server: 'linear', label: 'Linear', app: 'Release desk', name: 'release_desk_linear', url: 'http://x/d/linear/release_desk_linear', about: 'The tickets of the next release' },
      // The app's own tools: told as the app's, and loaded at the start as the manifest says (`always`).
      { installationId: 'd', server: 'releases', label: 'Releases', app: 'Release desk', name: 'release_desk_releases', url: 'http://x/d/releases/release_desk_releases', inApp: true, always: true },
      { installationId: 'e', server: 'releases', label: 'Releases', app: 'Other desk', name: 'release_desk_releases_2', url: 'http://x/e/releases/release_desk_releases_2', inApp: true, always: true },
      { installationId: 'e', server: 'docs', label: 'Docs', app: 'Other desk', name: 'release_desk_docs', url: 'http://x/e/docs/release_desk_docs' }
    ])
    expect(chatApps('deepseek', qa, '/p', {}).map((a) => [a.id, a.label, a.app, a.service])).toEqual([['d', 'Linear', 'Release desk', 'Linear'], ['d', 'Releases', 'Release desk', 'Releases'], ['e', 'Releases', 'Other desk', 'Releases'], ['e', 'Docs', 'Other desk', 'Docs']])
  })

  it("leaves the agent's own choice to each server", () => {
    fs.existsSync.mockReturnValue(true)
    fs.readFileSync.mockReturnValue('[mcp_servers.linear]\nurl = "https://mcp.linear.app/mcp"\n[mcp_servers.sentry]\ncommand = "x"\n')
    apps.installed = [installed({ keys: ['LINEAR', 'SENTRY'], connectors: { sentry: { agents: { codex: 'ours' } } } })]
    const { servers, exclude } = chatConnectors('codex', qa, '', { id: 's1', project: '/p' }, {})
    expect([servers.map((s) => s.server), exclude.map((s) => s.name)]).toEqual([['releases', 'sentry', 'docs'], ['sentry']])
    expect(agentConnectors('d')).toEqual({ linear: { codex: { name: 'linear', from: "Codex's settings" } }, sentry: { codex: { name: 'sentry', from: "Codex's settings" } } })
    fs.existsSync.mockReturnValue(false)
    fs.readFileSync.mockReturnValue('{}')
  })

  it("gives the app being built only to its session's chats, each server once listed", () => {
    apps.installed = []
    holders.manifest = holders.manifests['you/desk']
    apps.previews = { 'artifact:s1:a1': { sessionId: 's1', artifactId: 'a1', keys: ['LINEAR'], connectors: { linear: { tools: [] }, docs: { tools: [], error: 'unreachable' } } } }
    expect(chatConnectors('deepseek', qa, 'http://x', { id: 's1', project: '/p' }, {}).servers).toMatchObject([{ server: 'linear', building: true, url: 'http://x/artifact%3As1%3Aa1/linear/release_desk_linear' }])
    expect(chatConnectors('deepseek', qa, 'http://x', { id: 's2', project: '/p' }, {}).servers).toEqual([])
  })
})

describe('connectorServerName', () => {
  const none = new Set<string>()

  it('keeps the names from before an app could have several', () => {
    expect(connectorServerName('linear', 'default', [], none)).toBe('linear')
    expect(connectorServerName('linear-globex', 'default', ['save_issue'], none)).toBe('linear_globex')
    expect(connectorServerName('settings', 'default', [], none)).toBe('settings_2')
  })

  it('is never a name already taken', () => {
    expect(connectorServerName('desk', 'linear', [], new Set(['desk_linear', 'desk_linear_2']))).toBe('desk_linear_3')
  })

  it("cuts the installation's part so that the server's name and its longest tool's fit", () => {
    const slug = 'the-release-desk-of-the-whole-company-in-brussels'
    for (const server of ['default', 'linear', 'a_server_of_20_chars']) {
      const longest = 'x'.repeat(toolNameMax(server))
      for (const taken of [none, new Set([connectorServerName(slug, server, [longest], none)])]) {
        const name = connectorServerName(slug, server, ['short', longest], taken)
        expect(name.length + longest.length).toBeLessThanOrEqual(55)
        expect(name).toMatch(server === 'default' ? /^the_[a-z0-9_]+$/ : new RegExp(`^the_\\w+_${server}(_2)?$`))
      }
    }
    // One too long for any name does not cut the others' short.
    expect(connectorServerName(slug, 'default', ['x'.repeat(60)], none)).toHaveLength(40)
  })
})

describe('chatApps', () => {
  it('lists the installed apps with a connector and its keys, with the agent’s own when it has one', () => {
    const odoo = { app: 'vqa/odoo', name: 'Odoo', keys: ['ODOO_API_KEY'] }
    apps.installed = [{ ...odoo, id: 'a', connector: { error: 'refused' } }, { ...odoo, id: 'no-key', keys: [] }, { id: 'no-mcp', app: 'x/y', name: 'Y', keys: ['K'] }]
    expect(chatApps('deepseek', qa, '/p', {})).toEqual([{ id: 'a', server: 'default', label: 'Odoo', service: 'Odoo', error: 'refused', included: true }])
    fs.existsSync.mockReturnValue(true)
    fs.readFileSync.mockReturnValue('[mcp_servers.erp]\nurl = "https://acme.odoo.com/mcp"\n')
    expect(chatApps('codex', qa, '/p', {})[0].own).toEqual({ name: 'erp' })
    expect(chatApps('codex', { ...qa, id: 'none' }, '/p', {})).toEqual([])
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
    mcp: { default: { url: '{{ODOO_SITE}}/mcp' } }
  }

  beforeEach(() => {
    holders.manifest = odoo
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
    expect(agentConnectors('artifact:s1:h').default.codex).toEqual({ name: 'erp', from: "Codex's settings" })
  })
})
