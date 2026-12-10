import { describe, expect, it, vi } from 'vitest'
import type { ProviderStatus } from '../../agents/shared'
import { createSystemChecks, type SystemChecksDeps } from './system-checks'

const agent = (id: ProviderStatus['id'], installed: boolean, loggedIn?: boolean): ProviderStatus => ({
  id,
  installed,
  loggedIn,
  detail: '',
  connection: 'cli',
  secrets: []
})

function computer(over: Partial<SystemChecksDeps> = {}): SystemChecksDeps {
  return {
    path: vi.fn(async () => {}),
    locateGit: async () => ({ path: '/usr/bin/git' }),
    gitVersion: async () => '2.50.1',
    agents: async () => [agent('claude', true, true), agent('codex', false), agent('copilot', false)],
    findOnPath: async (name) => (name === 'npm' ? '/usr/local/bin/npm' : undefined),
    githubUser: async () => null,
    installCommand: (id) => `install ${id}`,
    ghInstallHint: () => 'brew install gh',
    ...over
  }
}

describe('systemChecks', () => {
  it('reports git, the agents, npm and the install commands', async () => {
    const checks = await createSystemChecks(computer())()
    expect(checks.git).toEqual({ ok: true, path: '/usr/bin/git', version: '2.50.1', install: 'install git' })
    expect(checks.agents.map((a) => a.id)).toEqual(['claude', 'codex', 'copilot'])
    expect(checks.install).toEqual({ claude: 'install claude', codex: 'install codex', copilot: 'install copilot', deepseek: 'install deepseek' })
    expect(checks.node).toBe(true)
    expect(checks.gh).toEqual({ installed: false, install: 'brew install gh' })
  })

  it('git missing: not ok, with the override that points nowhere', async () => {
    const checks = await createSystemChecks(computer({ locateGit: async () => ({ missingOverride: '/opt/git' }) }))()
    expect(checks.git).toEqual({ ok: false, missingOverride: '/opt/git', install: 'install git' })
  })

  it('git found but not running (no Command Line Tools): not ok, path kept', async () => {
    const checks = await createSystemChecks(computer({ gitVersion: async () => undefined }))()
    expect(checks.git).toMatchObject({ ok: false, path: '/usr/bin/git' })
  })

  it('no agent usable: the statuses are passed on as they are', async () => {
    const none = [agent('claude', true, false), agent('codex', false), agent('copilot', false)]
    const checks = await createSystemChecks(computer({ agents: async () => none }))()
    expect(checks.agents).toEqual(none)
  })

  it('gh installed and signed in gives the login; no npm', async () => {
    const checks = await createSystemChecks(
      computer({ findOnPath: async (name) => (name === 'gh' ? '/usr/local/bin/gh' : undefined), githubUser: async () => 'octocat' })
    )()
    expect(checks.gh).toEqual({ installed: true, user: 'octocat', install: 'brew install gh' })
    expect(checks.node).toBe(false)
  })

  it('refresh re-reads the PATH and asks the agents and gh again', async () => {
    const deps = computer({ agents: vi.fn(async () => []), githubUser: vi.fn(async () => null), findOnPath: async () => '/bin/x' })
    await createSystemChecks(deps)(true)
    expect(deps.path).toHaveBeenCalledWith(true)
    expect(deps.agents).toHaveBeenCalledWith(true)
    expect(deps.githubUser).toHaveBeenCalledWith(true)
  })

  it('calls during a check share it; a refresh never joins a plain check', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const path = vi.fn(() => gate)
    const systemChecks = createSystemChecks(computer({ path }))
    const first = systemChecks()
    expect(systemChecks()).toBe(first)
    const refreshed = systemChecks(true)
    expect(refreshed).not.toBe(first)
    expect(systemChecks()).toBe(refreshed)
    release()
    await Promise.all([first, refreshed])
    expect(path).toHaveBeenCalledTimes(2)
    // Once done, the next call checks again.
    await systemChecks()
    expect(path).toHaveBeenCalledTimes(3)
  })
})
