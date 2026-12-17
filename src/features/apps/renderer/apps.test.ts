import { describe, expect, it, vi } from 'vitest'
import type { AppItem, AppKeyDef, AppManifest } from '../shared'

// apps.ts reaches window and localStorage through the modules it loads.
vi.stubGlobal('window', { api: new Proxy({}, { get: () => () => undefined }), addEventListener: () => undefined })
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { agentsLine, appItemInstallationLabel, connectorInstalledLine, keyConnectedLine, keyRefusedLine, serverPlace } = await import('./apps')

const item = (app: string, installation?: string) => ({ app: { id: app, name: 'Linear' }, installation: installation && { id: installation, name: installation } }) as unknown as AppItem
const installation = (id: string, app: string) => ({ id, app, name: id, createdAt: 0, views: [] })

describe('appItemInstallationLabel', () => {
  it('names the installation only where the app has several', () => {
    const one = { apps: [installation('Linear', 'vqa/linear')] }
    const two = { apps: [installation('Linear', 'vqa/linear'), installation('Linear · Acme', 'vqa/linear')] }
    expect(appItemInstallationLabel(one, item('vqa/linear', 'Linear'))).toBeUndefined()
    expect(appItemInstallationLabel(two, item('vqa/linear', 'Linear · Acme'))).toBe('Linear · Acme')
    expect(appItemInstallationLabel(two, item('vqa/linear'))).toBeFalsy()
  })
})

describe('key lines', () => {
  it('says what a key is connected to, with what the check told', () => {
    expect(keyConnectedLine({ ok: true, account: 'Acme', user: 'Mara Keller' })).toBe('Connected to Acme as Mara Keller')
    expect(keyConnectedLine({ ok: true, account: 'Acme' })).toBe('Connected to Acme')
    expect(keyConnectedLine({ ok: true, user: 'Mara' })).toBe('Connected as Mara')
    expect(keyConnectedLine({ ok: true })).toBe('Connected')
  })

  const linear: AppKeyDef = { name: 'LINEAR_API_KEY', label: 'Linear API key', service: 'Linear' }
  const site: AppKeyDef = { name: 'JIRA_SITE', label: 'Site', format: 'site', secret: false, service: 'Jira' }
  const email: AppKeyDef = { name: 'JIRA_EMAIL', label: 'Email', secret: false, service: 'Jira' }
  const token: AppKeyDef = { name: 'JIRA_TOKEN', label: 'API token', service: 'Jira' }

  it('words a refusal as it was always worded', () => {
    expect(keyRefusedLine(linear, false)).toBe('Linear did not accept this key.')
    expect(keyRefusedLine(linear, true)).toBe('Linear no longer accepts this key')
    expect(keyRefusedLine({ name: 'KEY' }, false)).toBe('This key was not accepted.')
    expect(keyRefusedLine(site, false)).toBe('No Jira at this site.')
    expect(keyRefusedLine(token, false, [site, email, token])).toBe('Jira did not accept this email and token. The token may have expired.')
    expect(keyRefusedLine(token, true, [site, email, token])).toBe('Jira no longer accepts this token')
    expect(keyRefusedLine(email, false, [site, email, token])).toBe('Jira did not accept this email.')
  })
})

describe("an app's tools", () => {
  it('says which server each agent uses', () => {
    const own = (...names: string[]) => (p: string) => names.includes(p)
    expect(agentsLine(['claude', 'codex', 'copilot'], own())).toBe('Every agent uses this one')
    expect(agentsLine(['claude', 'codex', 'copilot'], own('claude'))).toBe('Claude Code uses its own · Codex and Copilot use this one')
    expect(agentsLine(['claude', 'codex'], own('claude', 'codex'))).toBe('Claude Code and Codex use their own')
    expect(agentsLine(['claude'], own())).toBe('Claude Code uses this one')
  })

  it('says where a server is', () => {
    expect(serverPlace({ url: 'https://mcp.linear.app/mcp' })).toBe('mcp.linear.app')
    expect(serverPlace({ url: '{{SITE}}/mcp' }, { SITE: 'https://acme.odoo.com' })).toBe('acme.odoo.com')
    expect(serverPlace({ url: '{{SITE}}/mcp' })).toBeUndefined()
    expect(serverPlace({ package: 'pg-mcp' })).toBe('On this computer')
    expect(serverPlace({ tools: 'mcp/releases.ts' })).toBeUndefined()
  })

  const read = { name: 'list', readOnly: true }
  const write = { name: 'save' }
  const url = 'https://mcp.example.com/mcp'
  const one: AppManifest = { name: 'Linear', mcp: { default: { url } } }
  const several: AppManifest = { name: 'Release desk', mcp: { linear: { url }, sentry: { url }, docs: { url } } }
  const ownLinear = { name: 'claude.ai Linear', from: 'claude.ai' }

  it('are summed up once installed, or said to be the agents’ own', () => {
    const linear = { ...installation('i1', 'vqa/linear'), connector: { tools: [read, write] } }
    expect(connectorInstalledLine(linear, one, ['claude', 'codex'], {})).toBe('The agent reads freely · asks before 1 change')
    expect(connectorInstalledLine(linear, one, ['claude'], { default: { claude: ownLinear } })).toBe('Claude Code keeps its own Linear tools')
    expect(connectorInstalledLine(installation('i1', 'vqa/linear'), one, ['claude'], {})).toBeUndefined()
  })

  it('are summed up over the servers the agents use, tools of the same name apart', () => {
    const connectors = { linear: { tools: [read, write] }, sentry: { tools: [read, write], access: { save: 'off' as const } }, docs: { tools: [write], off: true as const } }
    const desk = { ...installation('i1', 'you/desk'), connectors }
    expect(connectorInstalledLine(desk, several, ['claude'], {})).toBe('The agent reads freely · asks before 1 change · 1 off')
    expect(connectorInstalledLine(desk, several, ['claude'], { linear: { claude: ownLinear } })).toBe('The agent reads freely · 1 off')
    expect(connectorInstalledLine(desk, several, ['claude'], { linear: { claude: ownLinear }, sentry: { claude: ownLinear } })).toBe('Claude Code keeps its own Linear and Sentry tools')
  })
})
