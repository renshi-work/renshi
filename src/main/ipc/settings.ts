import { dirname, join } from 'node:path'
import type { NotificationSound, OpenTarget, Settings, SettingsAction } from '../../shared/app-settings'
import type { SettingsCalls, SettingsPaths } from '../../shared/contracts/settings'
import type { ProviderId } from '../../shared/core/agents'
import type { Handlers } from '../../shared/ipc-contract'
import { MAIN_ONLY_APP_ACTIONS } from '../../features/apps/shared'
import { MAIN_ONLY_EXTENSION_ACTIONS } from '../../features/browsers/shared'
import type { Track } from '../../shared/core/telemetry-events'

/** What the `settings` handlers need from the app. */
export interface SettingsHandlersDeps {
  get(): Settings
  /** `applySettingsAction` (src/main/settings): validates, saves and notifies; throws a readable error when refused. */
  apply(action: SettingsAction): { settings: Settings }
  reset(): Settings
  playSound(sound: NotificationSound): void
  paths(): SettingsPaths
  /** The user's home folder. */
  home: string
  /** Copilot CLI's own home when the settings move it (COPILOT_HOME), else empty. */
  copilotHome(): string
  /** Writes settings.json when it does not exist yet, so it can be opened. */
  ensureSettingsFile(): void
  exists(path: string): boolean
  /** Opens a file or folder with the default app; resolves with an error message, empty when it worked (Electron's `shell.openPath`). */
  openPath(path: string): Promise<string>
  signInAgent(provider: ProviderId): Promise<void>
  installAgent(provider: ProviderId): Promise<void>
  /** Saves (or forgets) a secret of an agent connection in the keychain. */
  setSecret(provider: ProviderId, connection: string, field: string, secret: string | null): void
  /** The agents' status is read again on next ask (a secret changed). */
  invalidateProviderStatus(): void
  /** The command that installs a tool on this OS (git) or the hint for the GitHub CLI. */
  installCommand(tool: 'git' | 'gh'): string
  runInTerminal(command: string): Promise<void>
  track: Track
}

/** Main's side of `window.api.settings`. */
export function settingsHandlers(deps: SettingsHandlersDeps): Handlers<SettingsCalls> {
  return {
    get: () => deps.get(),
    apply(action) {
      // Where an app's keys go is main's to write (saveHolder): the window renames with `app.rename`.
      // An identity's extensions are added and removed by the installer (their files are main's): the window has `browserExtensions`.
      if (MAIN_ONLY_APP_ACTIONS.includes(action.type) || MAIN_ONLY_EXTENSION_ACTIONS.includes(action.type)) throw new Error(`${action.type} is applied by Renshi itself, not from the window.`)
      const agentsBefore = action.type === 'extension.set' ? extensionAgents(deps.get(), action) : undefined
      const { settings } = deps.apply(action)
      if (action.type === 'bookmark.set' && !action.bookmark.id) deps.track('bookmark_added', { by: 'user' })
      // The user's own "Agents can use it" switch (an agent's ask answered is told by main: `asked: true`).
      if (action.type === 'extension.set') {
        const agents = extensionAgents(settings, action)
        if (agents !== agentsBefore) deps.track('extension_agents_changed', { on: agents, asked: false })
      }
      if (action.type === 'siteView.add') deps.track('site_view_added', { undo: !!action.view.id })
      return settings
    },
    reset: () => deps.reset(),
    playSound: (sound) => deps.playSound(sound),
    paths: () => deps.paths(),
    async openTarget(target) {
      const path = targetPath(target, deps)
      if (target === 'settings-file') deps.ensureSettingsFile()
      // A missing config file opens its folder instead.
      const error = await deps.openPath(deps.exists(path) ? path : dirname(path))
      if (error) throw new Error(error)
    },
    signInAgent: (provider) => deps.signInAgent(provider),
    installAgent: (provider) => deps.installAgent(provider),
    setAgentSecret(provider, connection, field, secret) {
      deps.setSecret(provider, connection, field, secret)
      deps.invalidateProviderStatus()
    },
    async installTool(tool) {
      const command = deps.installCommand(tool)
      // Linux installs need sudo, and "see cli.github.com" is not a command: the user copies those.
      if (/^(sudo|see) /.test(command)) throw new Error(`Run this in a terminal: ${command}`)
      return deps.runInTerminal(command)
    }
  }
}

function targetPath(target: OpenTarget, deps: SettingsHandlersDeps): string {
  switch (target) {
    case 'settings-file':
      return deps.paths().settings
    case 'data-folder':
      return deps.paths().data
    case 'claude-config':
      return join(deps.home, '.claude', 'settings.json')
    case 'codex-config':
      return join(deps.home, '.codex', 'config.toml')
    case 'copilot-config':
      // Copilot CLI's user MCP servers (the CLI's own home; COPILOT_HOME, also from Settings, moves it).
      return join(deps.copilotHome() || join(deps.home, '.copilot'), 'mcp-config.json')
  }
}

/** Whether agents can use the extension `action` names, in `settings`. */
function extensionAgents(settings: Settings, action: Extract<SettingsAction, { type: 'extension.set' }>): boolean {
  return !!settings.browserIdentities?.find((i) => i.id === action.identity)?.extensions?.find((e) => e.id === action.id)?.agents
}
