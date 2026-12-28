import { existsSync, readFileSync } from 'node:fs'
import { isRecord, readJson as readJsonFile, writeJsonAtomic } from '../../../../main/platform'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { userData } from '../electron'
import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk'
import { PROVIDER_IDS } from '../../../agents/shared'
import {
  connectorOf,
  DEFAULT_SERVER,
  INCLUDED_PUBLISHER,
  installationSlug,
  isOwnServer,
  isPackageServer,
  isRemoteServer,
  serverGiven,
  serverService,
  siteOf,
  standingAside,
  testingDown,
  TESTING_APP,
  TESTING_SERVER,
  type AgentConnectors,
  type AppConnectorState,
  type AppHolder,
  type AppManifest,
  type AppServerDef,
  type ConnectorUse,
  type ServerNames
} from '../../shared'
import { isNoProfile } from '../../../../shared/core/no-profile'
import type { ProviderId } from '../../../../shared/core/agents'
import { APP_SERVER_NAME_MAX, appServerName } from '../../../../shared/core/app-server-name'
import { codexTomlServers } from '../../../../shared/core/codex-config'
import type { AgentProfile } from '../../../../shared/core/profiles'
import { agentEnv, getSettings, knownProject } from '../host'
import { holderServers, missingServerKeys, serverNames } from './connector'
import { appInProject, holder, holderManifest, holderScope, sourceHolder } from '../keys/holders'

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
 * (a server named "odoo" may be another client's Odoo); none while the site is not entered. None for a server of another
 * kind: what an app brings itself, no agent has.
 */
export function ownServer(provider: ProviderId, def: AppServerDef, env: Env, site?: SiteValues): OwnServer | undefined {
  if (!isRemoteServer(def)) return undefined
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

/** By server of a holder's app, per agent: its own connector to the same service, if it has one working. */
export function agentConnectors(holderId: string): AgentConnectors {
  const site = holderSites(holderId)
  const env = agentEnv()
  const out: AgentConnectors = {}
  for (const { name, def } of holderServers(holderId)) {
    const found: AgentConnectors[string] = {}
    for (const provider of PROVIDER_IDS) {
      const own = ownServer(provider, def, env, site)
      if (own) found[provider] = { name: own.name, from: own.from }
    }
    if (Object.keys(found).length) out[name] = found
  }
  return out
}

/** Which server an agent uses for a service: the app's when it has none of its own, else what the user picked (its own by default). */
export function connectorUse(state: Pick<AppConnectorState, 'agents'> | undefined, provider: ProviderId, own: OwnServer | undefined): ConnectorUse {
  if (!own) return 'ours'
  return state?.agents?.[provider] ?? 'own'
}

/** Renshi's own servers' names: an app's never takes one. */
const RESERVED = new Set(['playwright', 'qa', 'settings'])

/** Copilot cuts `server-tool` at 64 characters, Codex past it: a server's name and a tool's stay within this, together. */
const NAMES_MAX = 55
/** What always stays of the installation's part. */
const SLUG_MIN = 8

const ownPart = (server: string) => (server === DEFAULT_SERVER ? '' : `_${server}`)

/** The longest name a tool of this server may have, whatever the installation is called. */
export const toolNameMax = (server: string): number => NAMES_MAX - SLUG_MIN - ownPart(server).length

/**
 * A server's name for the agent: the installation's short name and the server's (`release_desk_releases`), or the
 * first alone for `default` (`linear_globex`: "linear globex: save issue" in the chat). The installation's part is cut
 * so that the longest of `tools` fits.
 */
export function connectorServerName(slug: string, server: string, tools: string[], taken: Set<string>): string {
  const longest = Math.max(0, ...tools.map((tool) => tool.length).filter((length) => length <= toolNameMax(server)))
  const max = Math.min(APP_SERVER_NAME_MAX, NAMES_MAX - longest)
  let name = appServerName(slug, server, max)
  for (let n = 2; RESERVED.has(name) || taken.has(name); n++) name = appServerName(slug, server, max, `_${n}`)
  return name
}

/** What a holder's servers are named after: an installation's short name, a preview's app. */
function holderSlug(found: AppHolder): string {
  return installationSlug(found.installation ?? { name: holderManifest(found.id)?.name ?? '' })
}

/** The session a chat is in: its project is a path, or No project's. */
export interface ChatSession {
  id: string
  project: string
}

/** Whether one of an app's own servers stands in for this one (`AppOwnServerDef.insteadOf`). */
const standsInFor = (manifest: AppManifest | undefined, name: string) => Object.values(manifest?.mcp ?? {}).some((def) => isOwnServer(def) && def.insteadOf === name)

/**
 * Whether a holder's server is left out for the other of a vendor's server and the app's tools standing in for it: the
 * own ones while that one is given (`standingAside`), that one while it is not (`serverGiven`). Never both.
 */
const givesWay = (manifest: AppManifest | undefined, found: AppHolder | undefined, name: string) =>
  !!standingAside(manifest, found, name) || (standsInFor(manifest, name) && !serverGiven(manifest, found, name))

/** One of an app's servers a chat's agent gets: whose, the name the agent knows it by, its address on the ToolServer. */
export interface ChatConnector extends ServerNames {
  installationId: string
  /** Its name in the app's manifest. */
  server: string
  name: string
  url: string
  /** What the app says it is for. */
  about?: string
  /** The session's app being built (its preview's server, before its first Install). */
  building?: true
  /** Tools written in the app, not a vendor's service. */
  inApp?: true
  /** Its tools stay loaded where an agent would look them up when needed (`AppOwnServerDef.always`). */
  always?: true
}

/**
 * The apps' servers one agent gets in a chat (any profile but "No profile"), and its own servers to leave out
 * because the user picked the app's instead. `appsUrl`: the chat's base address for the apps' servers. `env`: what
 * its agent runs with.
 * Each server on its own: not one turned off, nor one whose keys are missing, nor one with nothing at its address, nor
 * the one of a vendor's server and the app's tools standing in for it that gives way: these while that one is given
 * (on, its keys set, listed without an error), else that one.
 * The session's apps being built count too, before their first Install: a server once check_app listed its tools, named
 * after the app, under the default rule (an agent's own connector is kept).
 * An app that only lives in sessions gives its servers where it has a view (`appInProject`).
 */
export function chatConnectors(provider: ProviderId, profile: AgentProfile, appsUrl: string, session: ChatSession, env: Env): { servers: ChatConnector[]; exclude: OwnServer[] } {
  const servers: ChatConnector[] = []
  const exclude: OwnServer[] = []
  if (isNoProfile(profile)) return { servers, exclude }
  const settings = getSettings()
  const previews = Object.entries(settings.appPreviews ?? {}).flatMap(([id, preview]) =>
    // Installed since: it runs as its installation, listed with them.
    preview.sessionId === session.id && sourceHolder({ kind: 'artifact', sessionId: session.id, artifactId: preview.artifactId })?.id === id ? [id] : []
  )
  const given = [...settings.apps.filter((found) => appInProject(found, session.project)).map((found) => found.id), ...previews].flatMap((id) => {
    const found = holder(id)
    const building = !found?.installation
    return holderServers(id).flatMap(({ name, def }) => {
      const state = connectorOf(found, name)
      // No MCP server at its address (an Odoo before 19.4): nothing to give, nothing to report.
      if (!found || state?.off || state?.error === 'missing' || missingServerKeys(id, def).length) return []
      // Testing that cannot start: the built-in test tools stand in for its server (never both in one chat).
      if (found.installation?.app === TESTING_APP && name === TESTING_SERVER && testingDown(settings.apps, session.project, knownProject(session.project))) return []
      // A vendor's server and the app's tools standing in for it: that one while it is given, else these.
      if (givesWay(holderManifest(id), found, name)) return []
      return building && (!state?.tools || state.error) ? [] : [{ found, name, def, state, building }]
    })
  })
  // Asked at every message (the briefing's hash): the agent's own files are only read when an app could give one.
  if (!given.length) return { servers, exclude }
  const taken = new Set(SERVERS[provider](env).map((s) => s.name.toLowerCase()))
  for (const { found, name: server, def, state, building } of given) {
    const own = ownServer(provider, def, env, holderSites(found.id))
    if (connectorUse(state, provider, own) !== 'ours') continue
    const name = connectorServerName(holderSlug(found), server, (state?.tools ?? []).map((tool) => tool.name), taken)
    taken.add(name)
    servers.push({
      installationId: found.id,
      server,
      ...serverNames(found.id, server),
      name,
      url: [appsUrl, ...[found.id, server, name].map(encodeURIComponent)].join('/'),
      ...(def.about && { about: def.about }),
      ...(building && { building: true as const }),
      ...(isOwnServer(def) && { inApp: true as const, ...(def.always && { always: true as const }) })
    })
    if (own && !building && !exclude.some((s) => s.name === own.name)) exclude.push(own)
  }
  return { servers, exclude }
}

/** One of an installed app's servers, for the list of a chat's MCP servers. */
export interface ChatApp extends ServerNames {
  id: string
  /** The server's name in the app's manifest. */
  server: string
  /** The service: "Linear". */
  service: string
  /** A program on this computer (an npm package of the app), not a service elsewhere. */
  local?: true
  /** Its app comes with Renshi (publisher `INCLUDED_PUBLISHER`). */
  included?: true
  /** Why its tools could not be listed (`AppConnectorState.error`). */
  error?: string
  /** The agent's own connector to the same service, when it has one. */
  own?: { name: string }
}

/**
 * The installed apps' servers a chat's agent can have, whether it gets each or keeps its own. None with "No profile", nor
 * one turned off, nor the one of a vendor's server and the app's tools standing in for it that gives way (as in
 * `chatConnectors`).
 */
export function chatApps(provider: ProviderId, profile: AgentProfile, project: string, env: Env): ChatApp[] {
  if (isNoProfile(profile)) return []
  return getSettings().apps.filter((found) => appInProject(found, project)).flatMap((installed) => {
    const found = holder(installed.id)
    const manifest = holderManifest(installed.id)
    return holderServers(installed.id).flatMap(({ name, def }) => {
      const state = connectorOf(found, name)
      if (state?.off || missingServerKeys(installed.id, def).length || givesWay(manifest, found, name)) return []
      const own = ownServer(provider, def, env, holderSites(installed.id))
      return [{
        id: installed.id,
        server: name,
        ...serverNames(installed.id, name),
        service: serverService(manifest, name),
        ...(isPackageServer(def) && { local: true as const }),
        ...(installed.app.split('/')[0] === INCLUDED_PUBLISHER && { included: true as const }),
        ...(state?.error && { error: state.error }),
        ...(own && { own: { name: own.name } })
      }]
    })
  })
}
