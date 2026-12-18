import type { ProviderId } from '../../../../shared/core/agents'
import type { AgentCatalog, AgentCatalogs, CatalogModel, ModelCapabilities } from '../types'

/**
 * Lists for tests only: what the installed CLIs listed on 2026-12-15 (Claude Code 2.1.346, Codex 0.175). The app never
 * offers a list it did not read from the agent (main/catalog.ts).
 */

const FULL = ['low', 'medium', 'high', 'xhigh', 'max']
const NO_XHIGH = ['low', 'medium', 'high', 'max']

/** A Claude model: five efforts, Auto and no Fast unless said otherwise. */
const claude = (id: string, label: string, defaultEffort: string | undefined, has: Partial<CatalogModel> = {}): CatalogModel => ({
  id,
  label,
  efforts: FULL,
  ...(defaultEffort && { defaultEffort }),
  fast: false,
  auto: true,
  ...has
})

/** Newest first per family. */
export const CLAUDE_MODELS: CatalogModel[] = [
  claude('claude-fable-5-2', 'Fable 5.2', 'medium', { fast: true }),
  claude('claude-fable-5-1', 'Fable 5.1', 'high'),
  claude('claude-fable-5', 'Fable 5', 'high'),
  claude('claude-opus-5-5', 'Opus 5.5', 'medium', { fast: true }),
  claude('claude-opus-5', 'Opus 5', 'high', { fast: true }),
  claude('claude-opus-4-8', 'Opus 4.8', 'high'),
  claude('claude-opus-4-7', 'Opus 4.7', 'xhigh'),
  claude('claude-opus-4-6', 'Opus 4.6', 'high', { efforts: NO_XHIGH }),
  claude('claude-sonnet-5-5', 'Sonnet 5.5', 'medium'),
  claude('claude-sonnet-5', 'Sonnet 5', 'high'),
  claude('claude-sonnet-4-6', 'Sonnet 4.6', 'high', { efforts: NO_XHIGH }),
  claude('claude-haiku-5-5', 'Haiku 5.5', 'medium'),
  claude('claude-haiku-4-5-20251001', 'Haiku 4.5', undefined, { aliases: ['claude-haiku-4-5'], efforts: [], auto: false })
]

const codex = (id: string, label: string, defaultEffort = 'medium', has: Partial<ModelCapabilities> = {}): CatalogModel => ({
  id,
  label,
  efforts: FULL,
  defaultEffort,
  fast: true,
  auto: false,
  ...has
})

/** In Codex's order, with its display names. */
export const CODEX_MODELS: CatalogModel[] = [
  codex('gpt-6.3-astra', 'GPT-6.3-Astra'),
  codex('gpt-6.2-sol', 'GPT-6.2-Sol', 'low'),
  codex('gpt-6.2-astra', 'GPT-6.2-Astra', 'low'),
  codex('gpt-6.1-terra', 'GPT-6.1 Terra', 'low'),
  codex('gpt-6.1-sol', 'GPT-6.1-Sol', 'low'),
  codex('gpt-6-astra', 'GPT-6-Astra'),
  codex('gpt-6-sol', 'GPT-6-Sol'),
  codex('gpt-6-luna', 'GPT-6-Luna'),
  codex('gpt-5.6-sol', 'GPT-5.6-Sol', 'low'),
  codex('gpt-5.6-terra', 'GPT-5.6-Terra'),
  codex('gpt-5.6-luna', 'GPT-5.6-Luna'),
  codex('gpt-5.5', 'GPT-5.5', 'medium', { efforts: ['low', 'medium', 'high', 'xhigh'] })
]

const copilot = (id: string, label: string, has: Partial<ModelCapabilities> = {}): CatalogModel => ({ id, label, efforts: FULL, fast: false, auto: false, ...has })

/** Models Copilot CLI offers a Copilot seat (GitHub's supported-models list, Copilot CLI column). */
export const COPILOT_MODELS: CatalogModel[] = [
  copilot('claude-opus-5.5', 'Claude Opus 5.5'),
  copilot('claude-haiku-4.5', 'Claude Haiku 4.5', { efforts: [] }),
  copilot('gpt-6.2-sol', 'GPT-6.2 Sol'),
  copilot('gpt-6.2-astra', 'GPT-6.2 Astra'),
  copilot('gpt-6.1-sol', 'GPT-6.1 Sol'),
  copilot('gpt-6.1-terra', 'GPT-6.1 Terra'),
  copilot('gpt-6-sol', 'GPT-6 Sol'),
  copilot('gpt-6-astra', 'GPT-6 Astra'),
  copilot('gpt-6-luna', 'GPT-6 Luna'),
  copilot('gpt-5.6-sol', 'GPT-5.6 Sol'),
  copilot('gpt-5.6-luna', 'GPT-5.6 Luna')
]

const deepseek = (id: string, label: string): CatalogModel => ({ id, label, efforts: ['off', 'low', 'high', 'max'], defaultEffort: 'high', fast: false, auto: false })

/**
 * Models DeepSeek's CLI offers (its `model` option lists what the account's route serves: these two on an API key,
 * 2026-12). V4.1 Flash takes images, V4 Pro does not. No "medium" effort; "off" thinks not at all.
 */
export const DEEPSEEK_MODELS: CatalogModel[] = [deepseek('deepseek-flash', 'DeepSeek V4.1 Flash'), deepseek('deepseek-v4-pro', 'DeepSeek V4 Pro')]

export const MODEL_CATALOGS: Record<ProviderId, CatalogModel[]> = {
  claude: CLAUDE_MODELS,
  codex: CODEX_MODELS,
  copilot: COPILOT_MODELS,
  deepseek: DEEPSEEK_MODELS
}

const read = (models: CatalogModel[]): AgentCatalog => ({ state: 'live', complete: false, models, defaultModel: models[0].id, remembered: [] })

/** Every agent's list as read, as if each answered. */
export const TEST_CATALOGS: AgentCatalogs = {
  claude: read(CLAUDE_MODELS),
  codex: read(CODEX_MODELS),
  copilot: read(COPILOT_MODELS),
  deepseek: read(DEEPSEEK_MODELS)
}

/** Every agent's list before it answered. */
export const LOADING_CATALOGS: AgentCatalogs = {
  claude: { state: 'loading', models: [], complete: false, remembered: [] },
  codex: { state: 'loading', models: [], complete: false, remembered: [] },
  copilot: { state: 'loading', models: [], complete: false, remembered: [] },
  deepseek: { state: 'loading', models: [], complete: false, remembered: [] }
}
