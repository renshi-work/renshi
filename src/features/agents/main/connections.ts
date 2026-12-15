import { createHash } from 'node:crypto'
import type { ProviderId } from '../../../shared/core/agents'
import { activeConnection, CLAUDE_ALIASES, CONNECTIONS, fieldValue, missingFields } from '../shared'
import { codexWorkspace } from './codex-workspaces/account'
import { agentsHost } from './host'
import type { ApiKeyConnection } from './acp-agents'

/** API keys and tokens of the agents' connections, keyed `provider:connection:field` (the host's keychain store). */
const store = {
  get: (id: string) => agentsHost().secrets.get(id),
  set: (id: string, secret: string | null) => agentsHost().secrets.set(id, secret),
  ids: () => agentsHost().secrets.ids(),
  unreadable: () => agentsHost().secrets.unreadable()
}
const getSettings = () => agentsHost().settings()

export function setConnectionSecret(provider: ProviderId, connection: string, field: string, secret: string | null) {
  const def = CONNECTIONS[provider].find((c) => c.id === connection)
  if (!def?.fields.some((f) => f.key === field && f.secret)) throw new Error(`Unknown secret ${connection}.${field}`)
  store.set(`${provider}:${connection}:${field}`, secret)
}

/** The agent's saved secrets, as `connection:field`; one this keychain cannot decrypt (saved by vQA) is not one. */
export function savedSecrets(provider: ProviderId): string[] {
  const unreadable = store.unreadable()
  return store
    .ids()
    .filter((id) => id.startsWith(`${provider}:`) && !unreadable.includes(id))
    .map((id) => id.slice(provider.length + 1))
}

/**
 * Whether a saved secret (`provider:connection:field`) is one the agent uses now: a secret field of its active
 * connection. A key of another connection waits until the user switches back.
 */
export function secretInUse(id: string): boolean {
  const [provider, connection, field] = id.split(':')
  if (!Object.hasOwn(CONNECTIONS, provider)) return false
  const { def } = activeConnection(getSettings().connections, provider as ProviderId)
  return def.id === connection && def.fields.some((f) => f.key === field && f.secret)
}

/** The agent's connection with every field resolved: saved values, fallbacks and keychain secrets. */
function resolved(provider: ProviderId) {
  const { def, connection } = activeConnection(getSettings().connections, provider)
  const values: Record<string, string> = {}
  for (const field of def.fields) {
    const value = field.secret ? store.get(`${provider}:${def.id}:${field.key}`) : fieldValue(connection, def, field)
    if (value) values[field.key] = value
  }
  return { def, connection, values }
}

/** What the agent's connection still needs, as a status line; undefined once it is set up. */
export function connectionProblem(provider: ProviderId): string | undefined {
  const { def } = activeConnection(getSettings().connections, provider)
  if (def.kind === 'cli') return undefined
  // A key saved by vQA that cannot be read, optional or not: run without it, the agent would fall back to other
  // credentials or be refused.
  const unreadable = store.unreadable()
  const again = def.fields.find((f) => f.secret && unreadable.includes(`${provider}:${def.id}:${f.key}`))
  if (again) return `Enter the ${again.label} again`
  const saved = savedSecrets(provider)
  const missing = missingFields(getSettings().connections, provider, (field) => saved.includes(`${def.id}:${field}`))
  if (!missing.length) return undefined
  if (def.kind === 'api-key') return `No ${def.fields[0].label} configured`
  return `Needs ${missing.join(', ')}`
}

/** Variables that pick Claude Code's credentials and endpoint; the user's shell must not mix in. */
const CLAUDE_AUTH_VARS = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'AWS_BEARER_TOKEN_BEDROCK',
  'ANTHROPIC_BEDROCK_BASE_URL',
  'ANTHROPIC_VERTEX_BASE_URL',
  'ANTHROPIC_VERTEX_PROJECT_ID',
  'ANTHROPIC_FOUNDRY_RESOURCE',
  'ANTHROPIC_FOUNDRY_API_KEY',
  'ANTHROPIC_FOUNDRY_BASE_URL',
  ...CLAUDE_ALIASES.map((a) => `ANTHROPIC_DEFAULT_${a.toUpperCase()}_MODEL`)
]

/** The Claude connections whose key Claude Code reads through `apiKeyHelper`, and the field holding it. */
const CLAUDE_HELPER_KEYS: Record<string, string> = { 'api-key': 'apiKey', gateway: 'token', openrouter: 'apiKey' }

/**
 * The Claude Code process environment for its connection, and the key it reads through an `apiKeyHelper` (sent as
 * both `x-api-key` and `Authorization: Bearer`) rather than from its env, which its Bash would inherit. The CLI's own
 * login leaves `env` as it is; every other connection replaces the auth variables with its own. Bedrock's and
 * Foundry's keys have no helper and stay in the env.
 */
export function claudeConnection(env: Record<string, string>): { env: Record<string, string>; key?: string } {
  const { def, values } = resolved('claude')
  if (def.kind === 'cli') return { env }
  const next = { ...env }
  for (const key of CLAUDE_AUTH_VARS) delete next[key]
  const set = (key: string, value: string | undefined) => {
    if (value) next[key] = value
  }
  const pins = () => CLAUDE_ALIASES.forEach((a) => set(`ANTHROPIC_DEFAULT_${a.toUpperCase()}_MODEL`, values[`${a}Model`]))
  switch (def.id) {
    case 'api-key':
    case 'gateway':
      set('ANTHROPIC_BASE_URL', values.baseUrl)
      break
    case 'openrouter':
      // No ANTHROPIC_API_KEY, not even empty: a set variable would outrank the helper.
      next.ANTHROPIC_BASE_URL = 'https://openrouter.ai/api'
      break
    case 'bedrock':
      next.CLAUDE_CODE_USE_BEDROCK = '1'
      set('AWS_REGION', values.region)
      set('AWS_PROFILE', values.profile)
      set('AWS_BEARER_TOKEN_BEDROCK', values.apiKey)
      set('ANTHROPIC_BEDROCK_BASE_URL', values.baseUrl)
      pins()
      break
    case 'vertex':
      next.CLAUDE_CODE_USE_VERTEX = '1'
      set('ANTHROPIC_VERTEX_PROJECT_ID', values.projectId)
      set('CLOUD_ML_REGION', values.region)
      set('ANTHROPIC_VERTEX_BASE_URL', values.baseUrl)
      pins()
      break
    case 'foundry':
      next.CLAUDE_CODE_USE_FOUNDRY = '1'
      set('ANTHROPIC_FOUNDRY_RESOURCE', values.resource)
      set('ANTHROPIC_FOUNDRY_API_KEY', values.apiKey)
      pins()
      break
  }
  const field = CLAUDE_HELPER_KEYS[def.id]
  return { env: next, ...(field && values[field] && { key: values[field] }) }
}

/** Base URLs of the Codex connections that are OpenAI-compatible providers with a fixed endpoint. */
const CODEX_ENDPOINTS: Record<string, string> = {
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1'
}

/** Where Codex connections pass their key; named in the provider's `env_key`. */
export const CODEX_KEY_VAR = 'RENSHI_MODEL_PROVIDER_API_KEY'

/**
 * Codex SDK options for its connection: an OpenAI API key (and base URL) as the SDK's own
 * options, any other provider as a `model_providers` entry selected with `model_provider`.
 */
export function codexConnection(): {
  apiKey?: string
  baseUrl?: string
  config?: Record<string, unknown>
  env: Record<string, string>
} {
  const { def, values } = resolved('codex')
  if (def.kind === 'cli') return { env: {} }
  if (def.kind === 'api-key') return { apiKey: values.apiKey, baseUrl: values.baseUrl, env: {} }
  // Built-in provider ids (openai, ollama…) cannot be redefined, so the app's own are prefixed.
  const id = `renshi_${def.id}`
  const provider: Record<string, unknown> = {
    name: def.label,
    base_url: CODEX_ENDPOINTS[def.id] ?? values.baseUrl,
    wire_api: 'responses'
  }
  const env: Record<string, string> = {}
  if (values.apiKey) {
    provider.env_key = CODEX_KEY_VAR
    env[CODEX_KEY_VAR] = values.apiKey
  }
  return { config: { model_provider: id, model_providers: { [id]: provider } }, env }
}

/**
 * The agent's API key connection (the key from the keychain, the base URL), or undefined when it runs on another
 * connection. ACP agents get it at launch (`AcpAgent.withConnection`: DeepSeek's in ./deepseek.ts).
 */
export function apiKeyConnection(provider: ProviderId): ApiKeyConnection | undefined {
  const { def, values } = resolved(provider)
  return def.kind === 'api-key' ? { apiKey: values.apiKey, baseUrl: values.baseUrl } : undefined
}

/**
 * A digest of what the agent's connection passes (method, fields, keychain secrets) and, on Codex's own sign-in, of the
 * ChatGPT workspace it is in (which picks the models), to tell that the one a running agent process started with is out
 * of date (`Chat`). Kept in memory only.
 */
export function connectionFingerprint(provider: ProviderId): string {
  const { def, values } = resolved(provider)
  const workspace = provider === 'codex' && def.kind === 'cli' ? codexWorkspace() : undefined
  return createHash('sha256').update(JSON.stringify([def.id, values, workspace])).digest('hex')
}

/**
 * A name for the agent's connection in files (the saved model lists): a digest of its method and fields, with only whether
 * each secret is set, since a short token could be guessed from a digest of it.
 */
export function connectionKey(provider: ProviderId): string {
  const { def, connection } = activeConnection(getSettings().connections, provider)
  const saved = savedSecrets(provider)
  const fields = def.fields.map((f) => [f.key, f.secret ? saved.includes(`${def.id}:${f.key}`) : fieldValue(connection, def, f)])
  return createHash('sha256').update(JSON.stringify([def.id, fields])).digest('hex').slice(0, 32)
}
