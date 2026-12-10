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
vi.mock('../keys/holders', () => ({ holderManifest: () => undefined, sourceHolder: () => undefined }))

const { chatConnectors } = await import('./agent-connectors')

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
