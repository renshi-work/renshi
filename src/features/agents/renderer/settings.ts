import { CpuIcon, SquareTerminalIcon } from 'lucide-react'
import type { SettingEntry, SettingsPageEntry } from '@/settings/page-entry'
import { AgentKeysToEnterMark } from '../../vqa-import/renderer'
import { AgentsSettings } from './AgentsSettings'
import { DefaultModelsSettings } from './DefaultModelsSettings'

/** Settings → Default models: the loadout, default permissions, Claude Code's fast mode. */
export const modelsSettingsPage: SettingsPageEntry<'models'> = { id: 'models', label: 'Default models', icon: CpuIcon, group: 'Personal', Page: DefaultModelsSettings }

/** Settings → Agents: each agent's install, sign-in or API key, executable path and config file. */
export const agentsSettingsPage: SettingsPageEntry<'agents'> = {
  id: 'agents',
  label: 'Agents',
  icon: SquareTerminalIcon,
  group: 'Agents & environment',
  Page: AgentsSettings,
  Badge: AgentKeysToEnterMark
}

/** Settings → Default models' searchable rows. */
export const modelsSettingRows: SettingEntry[] = [
  {
    id: 'loadout',
    page: 'models',
    label: 'Loadout',
    keywords: 'default model agent claude codex copilot github deepseek flash pro opus sonnet fable haiku gpt sol astra luna terra effort reasoning picker favorites'
  },
  { id: 'default-permissions', page: 'models', label: 'Default permissions', keywords: 'ask accept edits auto mode classifier full access new sessions' },
  { id: 'claude-fast', page: 'models', label: 'Claude Code fast mode', keywords: 'speed faster opus' }
]

/** Settings → Agents' searchable rows. */
export const agentsSettingRows: SettingEntry[] = [
  {
    id: 'agent-status',
    page: 'agents',
    label: 'Agent sign-in and API keys',
    keywords:
      'login connected claude code codex copilot github deepseek seat agent authentication api key base url gateway proxy litellm portkey bedrock aws vertex google foundry azure openrouter groq ollama local models install'
  },
  { id: 'agent-executable', page: 'agents', label: 'Executable path', keywords: 'binary cli claude code codex copilot deepseek dsh override' },
  { id: 'agent-config', page: 'agents', label: 'Agent config file', keywords: 'claude code codex copilot mcp settings.json config.toml mcp-config.json' }
]
