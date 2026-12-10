import type { NotificationSound, OpenTarget, Settings, SettingsAction } from '../app-settings'
import type { ProviderId } from '../core/agents'
import { defineContract } from '../ipc-contract'

/** Paths shown on the Advanced page. */
export interface SettingsPaths {
  data: string
  settings: string
  workspaces: string
  repos: string
  downloads: string
}

/** The settings (userData/settings.json, changed only through actions) and setting up the agents and tools: `window.api.settings`. */
export interface SettingsCalls {
  get(): Promise<Settings>
  /** Applies one change in main (validated; the screens and the agent share these). Rejects with a readable message. */
  apply(action: SettingsAction): Promise<Settings>
  reset(): Promise<Settings>
  /** Plays a completion sound once, for the settings "Test" button. */
  playSound(sound: NotificationSound): Promise<void>
  /** Opens a settings or configuration file (its folder when it does not exist yet) or the data folder. */
  openTarget(target: OpenTarget): Promise<void>
  paths(): Promise<SettingsPaths>
  /** Opens a terminal running the agent's sign-in command. */
  signInAgent(provider: ProviderId): Promise<void>
  /** Opens a terminal running the agent's install command. */
  installAgent(provider: ProviderId): Promise<void>
  /** Saves (or with null, forgets) a secret field of an agent connection in the keychain. */
  setAgentSecret(provider: ProviderId, connection: string, field: string, secret: string | null): Promise<void>
  /** Opens a terminal installing git or the GitHub CLI. */
  installTool(tool: 'git' | 'gh'): Promise<void>
}

export interface SettingsEvents {
  /** The settings changed (a screen, the agent's tools, main itself). */
  changed: { settings: Settings }
}

export const settingsContract = defineContract<SettingsCalls, SettingsEvents>('settings', {
  calls: {
    get: 'invoke',
    apply: 'invoke',
    reset: 'invoke',
    playSound: 'invoke',
    openTarget: 'invoke',
    paths: 'invoke',
    signInAgent: 'invoke',
    installAgent: 'invoke',
    setAgentSecret: 'invoke',
    installTool: 'invoke'
  },
  events: { changed: true }
})
