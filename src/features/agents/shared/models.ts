import type { CatalogModel } from './types'

/** A Claude alias: five efforts and Auto unless said otherwise, no Fast. */
const claude = (id: string, label: string, has: Partial<CatalogModel> = {}): CatalogModel => ({
  id,
  label,
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  fast: false,
  auto: true,
  ...has
})

/**
 * Claude Code's model aliases, run on Bedrock, Vertex AI and Foundry (each maps them to its own model ids, an older Haiku
 * included), when the CLI has not said what they can do there: the connection's own list, not one shipped as the
 * agent's.
 */
export const CLAUDE_ALIAS_MODELS: CatalogModel[] = [
  claude('fable', 'Fable'),
  claude('opus', 'Opus'),
  claude('sonnet', 'Sonnet'),
  claude('haiku', 'Haiku', { efforts: [], auto: false })
]
