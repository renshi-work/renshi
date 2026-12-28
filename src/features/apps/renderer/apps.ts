import { toast } from 'sonner'
import { AGENT_NAMES } from '../../agents/shared'
import {
  connectorOf,
  connectorSummary,
  isAppFiles,
  isOptionalKey,
  isRemoteServer,
  isSecretKey,
  refusedKeys,
  refusedLines,
  runningServers,
  savedConnectors,
  serverService,
  toolAccess,
  type AgentConnectors,
  type AppConnectorState,
  type AppInstallation,
  type AppItem,
  type AppKeyCheck,
  type AppKeyDef,
  type AppManifest,
  type AppObject,
  type AppServerDef,
  type AppsSettingsPart,
  type ConnectorUse
} from '../shared'
import type { ProviderId } from '../../../shared/core/agents'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { appViewActions } from './views/app-views'
import { appsClient } from './client'

/** What the apps read of a folder artifact (agent-artifacts' `AgentArtifact`, by its shape: this feature never imports that one). */
export interface FolderArtifact {
  id: string
  updatedAt: number
  writing?: boolean
}

/** A folder artifact holding an app (its manifest at the top), from its entries. */
export const isAppFolder = (entries: { path: string }[] | null | undefined) => !!entries && isAppFiles(entries.map((e) => e.path))

/** The skill the agent builds apps with. */
export const BUILD_APP_SKILL = 'build-app'

/** An app's item being dragged (set by `draggable` at drag start): the composer's drop hint names it, since a drag's data is only readable at the drop. */
let dragged: AppObject | null = null
export const setDraggedAppObject = (object: AppObject | null) => void (dragged = object)
export const draggedAppObject = () => dragged

/** The installation an app item came from, where it tells two apart (several installations of its app); undefined with one. */
export const appItemInstallationLabel = (settings: Pick<AppsSettingsPart, 'apps'>, item: AppItem): string | undefined =>
  item.app.id && item.installation && (settings.apps ?? []).filter((a) => a.app === item.app.id).length > 1 ? item.installation.name : undefined

/** What a key is connected to, as the app's check said: "Connected to Acme as Mara Keller". */
export function keyConnectedLine(check: AppKeyCheck): string {
  if (check.account && check.user) return `Connected to ${check.account} as ${check.user}`
  if (check.account) return `Connected to ${check.account}`
  if (check.user) return `Connected as ${check.user}`
  return 'Connected'
}

/** What a secret key is: "token" when its label says so. */
export const secretWord = (key: AppKeyDef) => (/token$/i.test(key.label ?? key.name) ? 'token' : 'key')

const lowerLabel = (key: AppKeyDef) => (key.label ?? key.name).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())

/**
 * A key the app's check refused: just typed ("did not accept"), or one that used to work ("no longer accepts"). A secret
 * one is refused with the plain fields beside it (`keys`: all the app's): "Jira did not accept this email and token."
 */
export function keyRefusedLine(key: AppKeyDef, before: boolean, keys: AppKeyDef[] = [key]): string {
  if (key.format === 'site' && key.service) return `No ${key.service} at this ${lowerLabel(key)}${before ? '' : '.'}`
  const plain = keys.filter((k) => !isSecretKey(k))
  const word = !isSecretKey(key) ? lowerLabel(key) : plain.length ? secretWord(key) : 'key'
  if (before) return key.service ? `${key.service} no longer accepts this ${word}` : `This ${word} is no longer accepted`
  const names = isSecretKey(key) ? plain.filter((k) => k.format !== 'site').map(lowerLabel) : []
  const what = new Intl.ListFormat('en-GB').format([...names, word])
  const line = key.service ? `${key.service} did not accept this ${what}.` : `This ${what} was not accepted.`
  return word === 'token' ? `${line} The token may have expired.` : line
}

/** "a Sentry token", "an API key": a key's label with its article, for "Needs a Sentry token". */
export const keyWithArticle = (key: AppKeyDef) => {
  const label = key.label ?? key.name
  // An initialism is read by its letters: "an MCP key", "an SSH key", "a URL".
  return `${/^[aeiou]/i.test(label) || /^[FHLMNRSX][A-Z0-9]/.test(label) ? 'an' : 'a'} ${label}`
}

/**
 * A holder's key state, for its header line: the first refused key (with the check's own words, `refusedLine`), else a
 * missing one (the secret first; an optional one never), else what a check said.
 */
export function appKeyState(keys: AppKeyDef[], holder: { keys?: string[]; keyChecks?: Record<string, AppKeyCheck> }) {
  const names = refusedKeys(holder.keyChecks)
  const refused = keys.find((k) => names.includes(k.name))
  const lacking = keys.filter((k) => !isOptionalKey(k) && !holder.keys?.includes(k.name))
  const missing = lacking.find(isSecretKey) ?? lacking[0]
  const connected = keys.map((k) => holder.keyChecks?.[k.name]).find((c) => c?.ok)
  const refusedLine = refused && refusedLines(holder.keyChecks)[refused.name]
  return { refused, refusedLine, missing, connected }
}

/** Which server an agent uses for a service: the app's when it has none of its own, else the user's pick (its own by default). */
export const connectorUseOf = (state: AppConnectorState | undefined, provider: ProviderId, hasOwn: boolean): ConnectorUse =>
  hasOwn ? (state?.agents?.[provider] ?? 'own') : 'ours'

const names = (providers: ProviderId[]) => new Intl.ListFormat('en-GB').format(providers.map((p) => AGENT_NAMES[p]))

/** The last line of a vendor's server: "Claude Code uses its own · Codex and Copilot use this one". */
export function agentsLine(agents: ProviderId[], usesOwn: (provider: ProviderId) => boolean): string {
  const own = agents.filter(usesOwn)
  const ours = agents.filter((p) => !usesOwn(p))
  if (!own.length && ours.length > 1) return 'Every agent uses this one'
  return [
    ...(own.length ? [`${names(own)} ${own.length > 1 ? 'use their' : 'uses its'} own`] : []),
    ...(ours.length ? [`${names(ours)} ${ours.length > 1 ? 'use' : 'uses'} this one`] : [])
  ].join(' · ')
}

/** Where a server is, beside its name: a vendor's host ("mcp.linear.app"), "On this computer" for a package. */
export function serverPlace(def: AppServerDef, values: Record<string, string> = {}): string | undefined {
  if ('package' in def) return 'On this computer'
  if (!isRemoteServer(def)) return undefined
  try {
    return new URL(def.url.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? '')).host
  } catch {
    return undefined
  }
}

/**
 * The install toast's line: what the agent may now do with the app's tools ("The agent reads freely, asks before 9
 * changes"), or, when every agent set up keeps its own server to the service, that ("Claude Code keeps its own Linear
 * tools"). Undefined for an app without servers, or whose servers listed no tools.
 */
export function connectorInstalledLine(installation: AppInstallation, manifest: Pick<AppManifest, 'name' | 'mcp'>, agents: ProviderId[], own: AgentConnectors): string | undefined {
  const found = { connectors: savedConnectors(installation) }
  const servers = runningServers(manifest).flatMap(({ name }) => {
    const state = connectorOf(found, name)
    return state?.tools?.length && !state.off ? [{ name, state }] : []
  })
  if (!servers.length) return undefined
  const keeps = (name: string, state: AppConnectorState) => agents.length > 0 && agents.every((p) => connectorUseOf(state, p, !!own[name]?.[p]) === 'own')
  const given = servers.filter(({ name, state }) => !keeps(name, state))
  if (!given.length) {
    const services = new Intl.ListFormat('en-GB').format(servers.map(({ name }) => serverService(manifest, name)))
    return `${names(agents)} ${agents.length > 1 ? 'keep their' : 'keeps its'} own ${services} tools`
  }
  // All of them in one line: a tool's name is one server's only.
  const all = given.flatMap(({ name, state }) => (state.tools ?? []).map((tool) => ({ key: `${name}/${tool.name}`, tool, access: toolAccess(state, tool) })))
  const summary = connectorSummary({
    tools: all.map(({ key, tool }) => ({ ...tool, name: key })),
    access: Object.fromEntries(all.map(({ key, access }) => [key, access]))
  })
  return `The agent ${summary.charAt(0).toLowerCase()}${summary.slice(1)}`
}

/**
 * After an install (or an "Update app" that brought a server), for an app with servers: one toast saying what the
 * agent may now do with their tools (or that the agents keep their own), whose Review opens the installation's Tools tab.
 */
export async function announceInstalled(installation: AppInstallation, manifest: AppManifest, agents: ProviderId[], updated = false) {
  if (!runningServers(manifest).length) return
  const own = await appsClient.agentConnectors(installation.id).catch(() => ({}))
  const line = connectorInstalledLine(installation, manifest, agents, own)
  if (!line) return
  // "Update app" that brought a server: the same toast, named after each installation it reached.
  toast(updated ? `${installation.name} updated` : `${manifest.name} installed`, {
    toasterId: RENSHI_TOASTER,
    description: line,
    action: { label: 'Review', onClick: () => appViewActions()?.settings(installation.id, 'tab:tools') }
  })
}
