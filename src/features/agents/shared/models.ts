import type { ProviderId } from '../../../shared/core/agents'

/** The models and effort levels each agent offers, for the model pickers and the agent's settings tools. */

/** Current models the installed Claude Code CLI knows, newest first per family. */
export const CLAUDE_MODELS = [
  { id: 'claude-fable-5-1', label: 'Fable 5.1' },
  { id: 'claude-fable-5', label: 'Fable 5' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { id: 'claude-opus-5', label: 'Opus 5' },
  { id: 'claude-opus-4-8', label: 'Opus 4.8' },
  { id: 'claude-opus-4-7', label: 'Opus 4.7' },
  { id: 'claude-opus-4-6', label: 'Opus 4.6' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { id: 'claude-sonnet-5', label: 'Sonnet 5' },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
  { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5' }
]

/** Current models of the catalog bundled with the Codex CLI 0.175 ("list" entries, by its priority), with its display names. */
export const CODEX_MODELS = [
  { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol' },
  { id: 'gpt-6.2-astra', label: 'GPT-6.2-Astra' },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol' },
  { id: 'gpt-6-astra', label: 'GPT-6-Astra' },
  { id: 'gpt-6-sol', label: 'GPT-6-Sol' },
  { id: 'gpt-6-luna', label: 'GPT-6-Luna' },
  { id: 'gpt-5.6-sol', label: 'GPT-5.6-Sol' },
  { id: 'gpt-5.6-terra', label: 'GPT-5.6-Terra' },
  { id: 'gpt-5.6-luna', label: 'GPT-5.6-Luna' },
  { id: 'gpt-5.5', label: 'GPT-5.5' }
]

/**
 * Models Copilot CLI offers a Copilot seat (GitHub's supported-models list, Copilot CLI column),
 * by Copilot's id convention. `auto` is left out: the app always runs an explicit model. The
 * runner checks the model against the signed-in CLI's own list (`listModels()`) at each start,
 * reports one this account does not have, and only asks for an effort the model supports.
 */
export const COPILOT_MODELS = [
  { id: 'claude-opus-5.5', label: 'Claude Opus 5.5' },
  { id: 'claude-haiku-4.5', label: 'Claude Haiku 4.5' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' },
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra' },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol' },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
  { id: 'gpt-6-sol', label: 'GPT-6 Sol' },
  { id: 'gpt-6-astra', label: 'GPT-6 Astra' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna' },
  { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol' },
  { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna' }
]

/**
 * Models DeepSeek's CLI offers (its `model` option lists what the account's route serves: these two on an API key,
 * 2026-12). V4.1 Flash takes images, V4 Pro does not. The runner checks the chat's model against that live list at
 * each start and names the ids it has when the account lacks one.
 */
export const DEEPSEEK_MODELS = [
  { id: 'deepseek-flash', label: 'DeepSeek V4.1 Flash' },
  { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' }
]

export const MODEL_CATALOGS: Record<ProviderId, Array<{ id: string; label: string }>> = {
  claude: CLAUDE_MODELS,
  codex: CODEX_MODELS,
  copilot: COPILOT_MODELS,
  deepseek: DEEPSEEK_MODELS
}

/**
 * Effort levels the pickers offer; Codex's are the ones all of its current models support,
 * Copilot's the SDK's (a model without reasoning levels runs without one, see main/copilot.ts), DeepSeek's its
 * CLI's reasoning efforts (no "medium"; "off" thinks not at all).
 */
export const EFFORTS: Record<ProviderId, string[]> = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['low', 'medium', 'high', 'xhigh', 'max'],
  copilot: ['low', 'medium', 'high', 'xhigh', 'max'],
  deepseek: ['off', 'low', 'high', 'max']
}
