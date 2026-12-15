import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProviderId } from '../../../shared/core/agents'
import { DEFAULT_CONNECTIONS, type AgentSettings, type ProviderStatus } from '../shared'
import { configureAgents, type AgentsHost } from './host'

// The login shell's PATH is not needed: every agent has its path set.
vi.mock('../../../main/platform', async (original) => ({ ...(await original<object>()), adoptUserPath: async () => {} }))
const copilot = vi.hoisted(() => ({ error: '', starts: 0 }))
vi.mock('./copilot-cli', async (original) => ({
  ...(await original<object>()),
  copilotClient: () => ({
    start: async () => {
      copilot.starts++
      if (copilot.error) throw new Error(copilot.error)
    },
    getAuthStatus: async () => ({ isAuthenticated: true })
  }),
  stopCopilotClient: async () => {}
}))

const { setToolOverrides } = await import('../../../main/platform')
const { agentVersion, providerStatuses, runnablePath, startFailure } = await import('./status')
const { TESTED_VERSION } = await import('./tested-versions')
const { copilotMismatch } = await import('./copilot-cli')

const folder = mkdtempSync(join(tmpdir(), 'renshi-status-test-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const paths: Partial<Record<ProviderId, string>> = {}
setToolOverrides((id) => (id === 'git' ? undefined : (paths[id] ?? join(folder, `no-${id}`))))

const settings = { agents: {}, loadout: [], defaultProvider: 'claude', connections: structuredClone(DEFAULT_CONNECTIONS) } as unknown as AgentSettings
let shown: ProviderStatus[][] = []
configureAgents({
  settings: () => settings,
  onSettingsChange: () => {},
  agentEnv: () => ({}),
  secrets: { get: () => undefined, set: () => {}, ids: () => [], unreadable: () => [] },
  keysFolder: folder,
  track: () => {},
  statusesChanged: (providers: ProviderStatus[]) => void shown.push(providers)
} as unknown as AgentsHost)

/** An agent's executable that answers `--version` with `line` and any other command as signed in. */
function install(id: ProviderId, line: string): string {
  const file = join(folder, id)
  writeFileSync(file, `#!/bin/sh\nif [ "$1" = --version ]; then echo '${line}'; else echo '{"loggedIn":true}'; fi\n`)
  chmodSync(file, 0o755)
  return (paths[id] = file)
}
const look = async (id: ProviderId) => (await providerStatuses(true)).find((s) => s.id === id)!

describe.skipIf(process.platform === 'win32')('an agent too old for Renshi', () => {
  beforeEach(() => {
    shown = []
    copilot.error = ''
    for (const id of Object.keys(paths) as ProviderId[]) delete paths[id]
  })

  it('needs an update by its status, and a newer one never does', async () => {
    install('claude', '2.1.311 (Claude Code)')
    expect(await look('claude')).toMatchObject({
      installed: true,
      outdated: 'agent',
      detail: `Version 2.1.311 is installed. Renshi needs ${TESTED_VERSION.claude} or newer.`,
      updateCommand: expect.any(String)
    })
    expect(agentVersion('claude')).toBe('2.1.311')
    for (const version of [TESTED_VERSION.claude, '99.0.0']) {
      install('claude', `${version} (Claude Code)`)
      const status = await look('claude')
      expect(status.outdated).toBeUndefined()
      expect(status.loggedIn).toBe(true)
      expect(agentVersion('claude')).toBe(version)
    }
    expect(agentVersion('codex')).toBeUndefined()
  })

  it('is refused at the start of a chat until it is updated, without another check by the user', async () => {
    const path = install('claude', '2.1.311 (Claude Code)')
    await look('claude')
    await expect(runnablePath('claude')).rejects.toThrow('Claude Code needs an update. Version 2.1.311 is installed.')
    install('claude', '99.0.0 (Claude Code)')
    expect(await runnablePath('claude')).toBe(path)
    // The window hears of it, so its card goes.
    expect(shown.at(-1)?.find((s) => s.id === 'claude')?.outdated).toBeUndefined()
  })

  it('says so when the agent refuses Renshi as it starts', async () => {
    install('claude', '99.0.0 (Claude Code)')
    await look('claude')
    install('claude', '2.1.311 (Claude Code)')
    const refused = 'This Claude Code (version 2.1.311) is too old to read MCP servers from the initialize request, so it started without them.'
    expect(await startFailure('claude', refused)).toMatch(/^Claude Code needs an update\. Version 2\.1\.311/)
    expect(shown).toHaveLength(1)
    // Any other failure keeps its words, and nothing is looked at.
    expect(await startFailure('claude', 'exited with code 1')).toBe('exited with code 1')
    expect(shown).toHaveLength(1)
  })

  const tooOld = 'SDK protocol version mismatch: SDK supports versions 4-4, but server reports version 3. Please update your SDK or server to ensure compatibility.'
  const tooNew = tooOld.replace('version 3', 'version 5')
  const unnamed = 'SDK protocol version mismatch: SDK supports versions 4-4, but server does not report a protocol version. Please update your server to ensure compatibility.'

  it('tells which side of Copilot’s protocol is behind', async () => {
    expect([tooOld, unnamed, tooNew, 'Timed out'].map(copilotMismatch)).toEqual(['agent', 'agent', 'renshi', undefined])
    install('copilot', '1.0.60')
    copilot.error = tooOld
    expect(await look('copilot')).toMatchObject({ outdated: 'agent', detail: `Version 1.0.60 is installed. Renshi needs ${TESTED_VERSION.copilot} or newer.` })
    install('copilot', '9.0.0')
    copilot.error = tooNew
    expect(await look('copilot')).toMatchObject({ outdated: 'renshi', detail: 'Copilot 9.0.0 needs a newer version of Renshi.' })
    install('copilot', '9.0.1')
    copilot.error = 'Timed out'
    expect((await look('copilot')).outdated).toBeUndefined()
  })
})
