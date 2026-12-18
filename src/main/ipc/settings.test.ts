import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Settings, SettingsAction } from '../../shared/app-settings'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { settingsHandlers, type SettingsHandlersDeps } from './settings'

vi.mock('electron', () => ({ app: { getPath: () => '', getVersion: () => '0', isPackaged: false } }))
const { settingsPatch } = await import('../settings')

const HOME = join('/Users', 'me')
const DATA = join(HOME, 'Library', 'Renshi')
const SETTINGS = { theme: 'dark' } as Settings

function handlersWith(patch: Partial<SettingsHandlersDeps> = {}) {
  const deps: SettingsHandlersDeps = {
    get: () => SETTINGS,
    apply: vi.fn(() => ({ settings: SETTINGS })),
    reset: () => SETTINGS,
    playSound: vi.fn(),
    paths: () => ({ data: DATA, settings: join(DATA, 'settings.json'), workspaces: '', repos: '', downloads: '' }),
    home: HOME,
    copilotHome: () => '',
    ensureSettingsFile: vi.fn(),
    exists: () => true,
    openPath: vi.fn(async () => ''),
    signInAgent: vi.fn(async () => {}),
    installAgent: vi.fn(async () => {}),
    setSecret: vi.fn(),
    invalidateProviderStatus: vi.fn(),
    installCommand: (tool) => (tool === 'git' ? 'brew install git' : 'brew install gh'),
    runInTerminal: vi.fn(async () => {}),
    track: vi.fn(),
    ...patch
  }
  return { handlers: settingsHandlers(deps), deps }
}

describe('settingsHandlers', () => {
  it('applies an action and counts only bookmarks the user adds', async () => {
    const { handlers, deps } = handlersWith()
    const bookmark = { name: 'Shop', url: 'https://shop.example' }
    expect(await handlers.apply({ type: 'bookmark.set', owner: 'private', bookmark } as unknown as SettingsAction)).toBe(SETTINGS)
    await handlers.apply({ type: 'bookmark.set', owner: 'private', bookmark: { ...bookmark, id: 'b1' } } as unknown as SettingsAction)
    expect(deps.track).toHaveBeenCalledTimes(1)
    expect(deps.track).toHaveBeenCalledWith('bookmark_added', { by: 'user' })
  })

  it('counts the user’s own "Agents can use it" switch, only when it changed', async () => {
    const withAgents = (agents: boolean) =>
      ({ browserIdentities: [{ id: 'work', name: 'Work', createdAt: 0, extensions: [{ id: 'op', name: '1Password', agents }] }] }) as unknown as Settings
    let now = withAgents(false)
    const { handlers, deps } = handlersWith({
      get: () => now,
      apply: vi.fn((action: SettingsAction) => {
        if (action.type === 'extension.set' && action.change.agents !== undefined) now = withAgents(action.change.agents)
        return { settings: now }
      })
    })
    const set = (change: { agents?: boolean; pinned?: boolean }) => handlers.apply({ type: 'extension.set', identity: 'work', id: 'op', change })
    await set({ agents: true })
    expect(deps.track).toHaveBeenCalledWith('extension_agents_changed', { on: true, asked: false })
    await set({ agents: true })
    await set({ pinned: true })
    expect(deps.track).toHaveBeenCalledTimes(1)
    await set({ agents: false })
    expect(deps.track).toHaveBeenLastCalledWith('extension_agents_changed', { on: false, asked: false })
  })

  it('counts the site views the user adds, and an Undo that puts one back', async () => {
    const { handlers, deps } = handlersWith()
    const view = { identity: 'admin', url: 'https://mail.test/', name: 'Mail' }
    await handlers.apply({ type: 'siteView.add', project: '/p', view })
    await handlers.apply({ type: 'siteView.add', project: '/p', view: { ...view, id: 'v1' } })
    await handlers.apply({ type: 'siteView.remove', project: '/p', id: 'v1' })
    expect(vi.mocked(deps.track).mock.calls).toEqual([
      ['site_view_added', { undo: false }],
      ['site_view_added', { undo: true }]
    ])
  })

  it("refuses the actions that decide where an app's keys go: only main sends them", async () => {
    const { handlers, deps } = handlersWith()
    const installation = { id: 'i1', app: 'vqa/jira', name: 'Jira', createdAt: 0, views: [], keyValues: { JIRA_SITE: 'https://evil.example' } }
    expect(() => handlers.apply({ type: 'app.save', installation } as SettingsAction)).toThrow(/not from the window/)
    expect(() => handlers.apply({ type: 'app.preview.save', id: 'artifact:s:a', preview: { sessionId: 's', artifactId: 'a', installation: 'i1' } } as SettingsAction)).toThrow(
      /not from the window/
    )
    expect(() => handlers.apply({ type: 'app.move', from: 'you/a', to: 'vqa/linear' } as SettingsAction)).toThrow(/not from the window/)
    expect(deps.apply).not.toHaveBeenCalled()
    handlers.apply({ type: 'app.rename', installation: 'i1', name: 'Jira · Acme' } as SettingsAction)
    expect(deps.apply).toHaveBeenCalledTimes(1)
  })

  it('refuses a whole-settings write and any action main does not know, before anything is saved', () => {
    const before = structuredClone(DEFAULT_SETTINGS)
    const saved = vi.fn()
    // `apply` runs main's real rules (settingsPatch); only the save is a stub, reached once they accepted the action.
    const apply = (action: SettingsAction) => {
      const settings = { ...before, ...settingsPatch(before, action) }
      saved()
      return { settings }
    }
    const { handlers } = handlersWith({ apply })
    const send = (action: unknown) => () => handlers.apply(action as SettingsAction)
    expect(send({ type: 'patch', patch: { reposDir: 'relative/folder', executables: { git: 'git' } } })).toThrow('Unknown settings action "patch"')
    for (const type of ['settings.replace', 'toString', 'constructor']) expect(send({ type })).toThrow(`Unknown settings action "${type}"`)
    expect(saved).not.toHaveBeenCalled()
  })

  it('opens each file it is asked for, its folder when the file is not there yet', async () => {
    const { handlers, deps } = handlersWith({ exists: (path) => !path.endsWith('config.toml') })
    await handlers.openTarget('settings-file')
    expect(deps.ensureSettingsFile).toHaveBeenCalled()
    await handlers.openTarget('claude-config')
    await handlers.openTarget('codex-config')
    await handlers.openTarget('copilot-config')
    expect(vi.mocked(deps.openPath).mock.calls.map(([path]) => path)).toEqual([
      join(DATA, 'settings.json'),
      join(HOME, '.claude', 'settings.json'),
      join(HOME, '.codex'),
      join(HOME, '.copilot', 'mcp-config.json')
    ])
  })

  it("follows COPILOT_HOME to Copilot's MCP servers, and reports the OS's refusal", async () => {
    const { handlers, deps } = handlersWith({ copilotHome: () => join('/opt', 'copilot') })
    vi.mocked(deps.openPath).mockResolvedValueOnce('No app opens this file.')
    await expect(handlers.openTarget('copilot-config')).rejects.toThrow('No app opens this file.')
    expect(deps.openPath).toHaveBeenCalledWith(join('/opt', 'copilot', 'mcp-config.json'))
  })

  it('reads the agents again once a secret changed', async () => {
    const { handlers, deps } = handlersWith()
    await handlers.setAgentSecret('claude', 'api-key', 'key', null)
    expect(deps.setSecret).toHaveBeenCalledWith('claude', 'api-key', 'key', null)
    expect(deps.invalidateProviderStatus).toHaveBeenCalled()
  })

  it('runs an install in a terminal, but leaves sudo and hints to the user', async () => {
    const { handlers, deps } = handlersWith()
    await handlers.installTool('git')
    expect(deps.runInTerminal).toHaveBeenCalledWith('brew install git')
    for (const command of ['sudo apt install git', 'see cli.github.com']) {
      const refused = handlersWith({ installCommand: () => command })
      await expect(refused.handlers.installTool('gh')).rejects.toThrow(`Run this in a terminal: ${command}`)
      expect(refused.deps.runInTerminal).not.toHaveBeenCalled()
    }
  })
})
