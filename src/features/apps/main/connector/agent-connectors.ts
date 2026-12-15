import { existsSync, readFileSync } from 'node:fs'
import { isRecord, readJson as readJsonFile, writeJsonAtomic } from '../../../../main/platform'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { userData } from '../electron'
import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk'
import { PROVIDER_IDS } from '../../../agents/shared'
import { keysComplete, siteOf, type AgentConnectors, type AppConnectorDef, type ConnectorUse } from '../../shared'
import { isNoProfile } from '../../../../shared/core/no-profile'
import type { ProviderId } from '../../../../shared/core/agents'
import { codexTomlServers } from '../../../../shared/core/codex-config'
import type { AgentProfile } from '../../../../shared/core/profiles'
import type { AppInstallation } from '../../shared'
import { agentEnv, getSettings } from '../host'
import { connectorDef, holderConnectorDef } from './connector'
import { holderManifest, holderScope, sourceHolder } from '../keys/holders'

/**
 * An agent's own connector to an app's service (a Linear server in its own configuration, or a claude.ai
 * connector), so that an installation's connector is not given to an agent that already has one, unless the
 * user picks it; and when they do, the agent's own is left out of its Renshi chats (never by editing its
 * configuration: an option of that one agent process).
 *
 * - Claude Code: its own files, read when asked (no process started): the user's servers (`mcpServers` of
 *   `~/.claude.json`) and the claude.ai connectors it has connected (`claudeAiMcpEverConnected`) minus those waiting
 *   for sign-in (`~/.claude/mcp-needs-auth-cache.json`); corrected by what each chat's process reports
 *   (`mcpServerStatus`, kept in `<userData>/agent-mcp-servers.json`): a server it reported wins over the files.
 * - Codex: `[mcp_servers.<name>]` tables of `$CODEX_HOME/config.toml` (not `enabled = false`).
 * - Copilot: `mcpServers` of `$COPILOT_HOME/mcp-config.json`.
 */

/** A server in an agent's own configuration. */
export interface OwnServer {
  /** Its name in the agent's configuration: `claude.ai Linear`, `linear`. */
  name: string
  url?: string
  /** "claude.ai", "Claude Code's settings"… */
  from: string
  /** Copilot: its configuration, to give it again with no tools (that leaves it out of a chat). */
  config?: Record<string, unknown>
  /** Claude Code, as a chat's process reported it: connected or not (one waiting for sign-in or failed is not its own). */
  connected?: boolean
}

/** The environment an agent runs with (the chat's, Settings → Variables included): it may move the agent's files. */
type Env = Record<string, string | undefined>

const claudeFile = () => join(userData(), 'agent-mcp-servers.json')
let claudeReported: OwnServer[] | null = null

/** What Claude Code's processes reported last, every server with whether it was connected. */
function reportedClaude(): OwnServer[] {
  if (claudeReported) return claudeReported
  const guard = (v: unknown) => isRecord(v) && (v.claude === undefined || Array.isArray(v.claude))
  claudeReported = readJsonFile<{ claude?: OwnServer[] }>(claudeFile(), { fallback: {}, guard, cache: true }).claude ?? []
  return claudeReported
}

/** What a Claude Code process reported (each chat's, after its start), without Renshi's own servers. */
export function noteClaudeServers(statuses: McpServerStatus[], ours: Set<string>) {
  const servers: OwnServer[] = statuses
    .filter((s) => !ours.has(s.name) && s.source !== 'sdk' && s.source !== 'dynamic')
    .map((s) => {
      const config = s.config as { url?: unknown } | undefined
      const claudeAi = s.source === 'claudeai' || s.scope === 'claudeai' || s.config?.type === 'claudeai-proxy'
      return {
        name: s.name,
        ...(!claudeAi && typeof config?.url === 'string' && { url: config.url }),
        from: claudeAi ? 'claude.ai' : "Claude Code's settings",
        connected: s.status === 'connected'
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
  if (JSON.stringify(servers) === JSON.stringify(reportedClaude())) return
  claudeReported = servers
  try {
    writeJsonAtomic(claudeFile(), { claude: servers }, { space: 2 })
  } catch (err) {
    console.warn('agent-mcp-servers.json:', err)
  }
}

const readJson = (path: string): Record<string, unknown> => {
  try {
    return JSON.parse(readText(path) ?? '{}') as Record<string, unknown>
  } catch {
    return {}
  }
}

/** Claude Code's own servers as its files name them. */
function claudeFileServers(env: Env): OwnServer[] {
  const dir = env.CLAUDE_CONFIG_DIR
  const config = readJson(dir ? join(dir, '.claude.json') : join(homedir(), '.claude.json'))
  const needsAuth = readJson(join(dir || join(homedir(), '.claude'), 'mcp-needs-auth-cache.json'))
  return [
    ...Object.entries((config.mcpServers ?? {}) as Record<string, { url?: unknown }>).map(([name, server]) => ({
      name,
      ...(typeof server?.url === 'string' && { url: server.url }),
      from: "Claude Code's settings"
    })),
    ...((Array.isArray(config.claudeAiMcpEverConnected) ? config.claudeAiMcpEverConnected : []) as unknown[])
      .filter((name): name is string => typeof name === 'string' && !Object.hasOwn(needsAuth, name))
      .map((name) => ({ name, from: 'claude.ai' }))
  ]
}

/** Claude Code's own servers from its files, then corrected by what its processes reported. */
function claudeServers(env: Env): OwnServer[] {
  const fromFiles = claudeFileServers(env)
  const reported = reportedClaude()
  const known = new Set(reported.map((s) => s.name))
  return [...reported.filter((s) => s.connected !== false), ...fromFiles.filter((s) => !known.has(s.name))]
}

function readText(path: string): string | undefined {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined
  } catch {
    return undefined
  }
}

/** `[mcp_servers.<name>]` tables of Codex's config.toml, without those turned off: their name and url. */
function codexServers(env: Env): OwnServer[] {
  const home = env.CODEX_HOME || join(homedir(), '.codex')
  return codexTomlServers(readText(join(home, 'config.toml')) ?? '')
    .filter((server) => !server.off)
    .map((server) => ({ ...server, from: "Codex's settings" }))
}

/** `mcpServers` of Copilot's mcp-config.json. */
function copilotServers(env: Env): OwnServer[] {
  const home = env.COPILOT_HOME || join(homedir(), '.copilot')
  try {
    const parsed = JSON.parse(readText(join(home, 'mcp-config.json')) ?? '{}') as { mcpServers?: Record<string, Record<string, unknown>> }
    return Object.entries(parsed.mcpServers ?? {}).map(([name, config]) => ({
      name,
      ...(typeof config.url === 'string' && { url: config.url }),
      from: "Copilot's settings",
      config
    }))
  } catch {
    return []
  }
}

/** DeepSeek's own MCP servers are not read (its profile files are not a stable format): it uses the app's connector. */
const deepseekServers = (): OwnServer[] => []

const SERVERS: Record<ProviderId, (env: Env) => OwnServer[]> = { claude: claudeServers, codex: codexServers, copilot: copilotServers, deepseek: deepseekServers }

const FILE_SERVERS: Record<ProviderId, (env: Env) => OwnServer[]> = { ...SERVERS, claude: claudeFileServers }

/** An agent's own servers as its files name them, without what its processes reported (Claude Code's). */
export const agentFileServers = (provider: ProviderId, env: Env): OwnServer[] => FILE_SERVERS[provider](env)

const hostOf = (url: string | undefined): string | undefined => {
  try {
    return url ? new URL(url.replace(/\{\{\w+\}\}/g, 'x')).hostname.toLowerCase() : undefined
  } catch {
    return undefined
  }
}

/** The service a connector's address names: `linear` for mcp.linear.app. */
function serviceWord(host: string): string | undefined {
  const labels = host.split('.').slice(0, -1).filter((l) => !['mcp', 'www', 'api', 'app'].includes(l))
  return labels[labels.length - 1]
}

/** A holder's site keys, as origins (`https://acme.odoo.com`): what fills a site-based connector url. */
export type SiteValues = (name: string) => string | undefined

/** A holder's site keys' values; any other key gives nothing. */
export function holderSites(holderId: string): SiteValues {
  const sites = new Set((holderManifest(holderId)?.keys ?? []).filter((k) => k.format === 'site').map((k) => k.name))
  const scope = holderScope(holderId)
  return (name) => {
    if (!sites.has(name)) return undefined
    const value = scope.key?.(name)
    return value ? siteOf(value) : undefined
  }
}

/**
 * The agent's own connector to the same service as `def`. A fixed url (Linear's): same host, or a name with the
 * service's word. A url on a site key (`{{ODOO_SITE}}/mcp`): filled with the holder's site, then the same host only
 * (a server named "odoo" may be another client's Odoo); none while the site is not entered.
 */
export function ownServer(provider: ProviderId, def: AppConnectorDef, env: Env, site?: SiteValues): OwnServer | undefined {
  const onSite = /\{\{\w+\}\}/.test(def.url)
  let url = def.url
  if (onSite) {
    let missing = false
    url = url.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
      const value = site?.(name)
      if (!value) missing = true
      return value ?? ''
    })
    if (missing) return undefined
  }
  const host = hostOf(url)
  if (!host) return undefined
  const word = onSite ? undefined : serviceWord(host)
  return SERVERS[provider](env).find((s) => {
    if (hostOf(s.url) === host) return true
    const words = s.name.toLowerCase().split(/[^a-z0-9]+/)
    return !!word && words.includes(word)
  })
}

/** Per agent, its own connector to the service of a holder's connector (an installation's, or a preview's), if it has one working. */
export function agentConnectors(holderId: string): AgentConnectors {
  const def = holderConnectorDef(holderId)
  if (!def) return {}
  const site = holderSites(holderId)
  const env = agentEnv()
  const out: AgentConnectors = {}
  for (const provider of PROVIDER_IDS) {
    const own = ownServer(provider, def, env, site)
    if (own) out[provider] = { name: own.name, from: own.from }
  }
  return out
}

/** Which connector an agent uses: this installation's when it has none of its own, else what the user picked (its own by default; a preview has no pick). */
export function connectorUse(found: Pick<AppInstallation, 'connector'>, provider: ProviderId, own: OwnServer | undefined): ConnectorUse {
  if (!own) return 'ours'
  return found.connector?.agents?.[provider] ?? 'own'
}

/** Renshi's own servers' names: a connector never takes one. */
const RESERVED = new Set(['playwright', 'qa', 'settings'])

/** The connector's name for the agent, from the installation's: `linear_globex` ("linear globex: save issue" in the chat). */
export function connectorServerName(found: Pick<AppInstallation, 'name'>, taken: Set<string>): string {
  const base =
    found.name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'app'
  let name = base
  for (let n = 2; RESERVED.has(name) || taken.has(name); n++) name = `${base}_${n}`
  return name
}

/** A connector a chat's agent gets: the installation, the name the agent knows it by, its address on the ToolServer. */
export interface ChatConnector {
  installationId: string
  /** The installation's name: "Linear · Globex". */
  label: string
  name: string
  url: string
  /** The session's app being built (its preview's connector, before its first Install). */
  building?: true
}

/**
 * The connectors one agent gets in a chat (any profile but "No profile"), and its own servers to leave out
 * because the user picked this app's connector instead. `appsUrl`: the chat's base address for app connectors. `env`: what
 * its agent runs with.
 * The session's apps being built count too, before their first Install: once check_app connected one (its preview
 * holds every key and listed tools), named after the app, under the default rule (an agent's own connector is kept).
 */
export function chatConnectors(provider: ProviderId, profile: AgentProfile, appsUrl: string, sessionId: string, env: Env): { servers: ChatConnector[]; exclude: OwnServer[] } {
  const servers: ChatConnector[] = []
  const exclude: OwnServer[] = []
  if (isNoProfile(profile)) return { servers, exclude }
  const settings = getSettings()
  const installed = settings.apps.filter((found) => found.keys?.length)
  const previews = Object.entries(settings.appPreviews ?? {}).filter(
    ([, preview]) => preview.sessionId === sessionId && preview.connector?.tools && !preview.connector.error
  )
  // Asked at every message (the briefing's hash): the agent's own files are only read when an app could give one.
  if (!installed.length && !previews.length) return { servers, exclude }
  const ownNames = new Set(SERVERS[provider](env).map((s) => s.name.toLowerCase()))
  const taken = new Set<string>(ownNames)
  for (const found of installed) {
    const def = connectorDef(found)
    // No MCP server at its address (an Odoo before 19.4): nothing to give, nothing to report.
    if (!def || found.connector?.error === 'missing') continue
    const own = ownServer(provider, def, env, holderSites(found.id))
    if (connectorUse(found, provider, own) !== 'ours') continue
    const name = connectorServerName(found, taken)
    taken.add(name)
    servers.push({ installationId: found.id, label: found.name, name, url: `${appsUrl}/${found.id}/${name}` })
    if (own && !exclude.some((s) => s.name === own.name)) exclude.push(own)
  }
  for (const [id, preview] of previews) {
    // Installed since: it runs as its installation, listed above.
    if (sourceHolder({ kind: 'artifact', sessionId, artifactId: preview.artifactId })?.id !== id) continue
    const def = holderConnectorDef(id)
    const manifest = holderManifest(id)
    if (!def || !manifest || !keysComplete(manifest.keys ?? [], preview.keys)) continue
    if (connectorUse(preview, provider, ownServer(provider, def, env, holderSites(id))) !== 'ours') continue
    const name = connectorServerName({ name: manifest.name }, taken)
    taken.add(name)
    servers.push({ installationId: id, label: manifest.name, building: true, name, url: `${appsUrl}/${encodeURIComponent(id)}/${name}` })
  }
  return { servers, exclude }
}

/** An installed app with a connector, for the list of a chat's MCP servers. */
export interface ChatApp {
  id: string
  /** The installation's name: "Linear · Globex". */
  label: string
  /** The service: "Linear". */
  service: string
  /** Why its tools could not be listed (`AppConnectorState.error`). */
  error?: string
  /** The agent's own connector to the same service, when it has one. */
  own?: { name: string }
}

/** The installed apps whose connector a chat's agent can have, whether it gets it or keeps its own. None with "No profile". */
export function chatApps(provider: ProviderId, profile: AgentProfile, env: Env): ChatApp[] {
  if (isNoProfile(profile)) return []
  return getSettings().apps.flatMap((found) => {
    const def = found.keys?.length ? connectorDef(found) : undefined
    if (!def) return []
    const own = ownServer(provider, def, env, holderSites(found.id))
    const error = found.connector?.error
    return [{ id: found.id, label: found.name, service: holderManifest(found.id)?.name ?? found.name, ...(error && { error }), ...(own && { own: { name: own.name } }) }]
  })
}
