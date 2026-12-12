import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROVIDER_IDS } from '../../../agents/shared'
import type { AgentProfile } from '../../../../shared/core/profiles'

// Every file read goes through these: an agent's own configuration (~/.claude.json, config.toml, mcp-config.json) and
// what Claude Code reported (agent-mcp-servers.json).
const fs = vi.hoisted(() => ({ existsSync: vi.fn(() => false), readFileSync: vi.fn(() => '{}') }))
vi.mock('node:fs', async (actual) => ({ ...(await actual<object>()), ...fs }))
vi.mock('../electron', () => ({ userData: () => '/nowhere' }))
vi.mock('../host', () => ({ getSettings: () => ({ apps: [{ id: 'i1', appId: 'vqa/linear', name: 'Linear' }], appPreviews: {} }) }))
vi.mock('./connector', () => ({ connectorDef: () => undefined, holderConnectorDef: () => undefined }))
vi.mock('../keys/holders', () => ({ holderManifest: () => undefined, holderScope: () => ({}), sourceHolder: () => undefined }))

const { chatConnectors, ownServer } = await import('./agent-connectors')

const qa = { id: 'builtin:qa', name: 'QA', instructions: '', tools: { browser: true, results: true, artifacts: true } } as AgentProfile

beforeEach(() => {
  fs.existsSync.mockClear()
  fs.readFileSync.mockClear()
})

describe('chatConnectors', () => {
  it("with no app holding a key and no preview connected, reads none of the agent's files", () => {
    for (const provider of PROVIDER_IDS) expect(chatConnectors(provider, qa, '', 's1')).toEqual({ servers: [], exclude: [] })
    expect(fs.existsSync).not.toHaveBeenCalled()
    expect(fs.readFileSync).not.toHaveBeenCalled()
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
    expect(ownServer('codex', odoo, acme)?.name).toBe('erp')
    codex('[mcp_servers.odoo]\nurl = "https://globex.odoo.com/mcp"\n')
    expect(ownServer('codex', odoo, acme)).toBeUndefined()
    codex('[mcp_servers.odoo]\ncommand = "npx"\n')
    expect(ownServer('codex', odoo, acme)).toBeUndefined()
  })

  it('matches nothing while the site is not entered', () => {
    codex('[mcp_servers.erp]\nurl = "https://acme.odoo.com/mcp"\n')
    expect(ownServer('codex', odoo, () => undefined)).toBeUndefined()
    expect(ownServer('codex', odoo)).toBeUndefined()
  })

  it("keeps matching a fixed url by host or by the service's name", () => {
    const linear = { url: 'https://mcp.linear.app/mcp' }
    codex('[mcp_servers.tracker]\nurl = "https://mcp.linear.app/sse"\n')
    expect(ownServer('codex', linear)?.name).toBe('tracker')
    codex('[mcp_servers.linear]\ncommand = "npx"\n')
    expect(ownServer('codex', linear)?.name).toBe('linear')
  })
})
