import { toast } from 'sonner'
import { AGENT_NAMES } from '../../agents/shared'
import {
  connectorSummary,
  isAppFiles,
  isOptionalKey,
  isSecretKey,
  refusedKeys,
  refusedLines,
  type AgentConnectors,
  type AppInstallation,
  type AppItem,
  type AppKeyCheck,
  type AppKeyDef,
  type AppManifest,
  type AppObject,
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
  return `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`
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

/** Which connector an agent uses: the app's when it has none of its own, else the user's pick (its own by default). */
export const connectorUseOf = (installation: AppInstallation, provider: ProviderId, hasOwn: boolean): ConnectorUse =>
  hasOwn ? (installation.connector?.agents?.[provider] ?? 'own') : 'ours'

/**
 * The install toast's line: what the agent may now do through the connector ("The agent reads freely, asks
 * before 9 changes"), or, when every agent set up keeps its own, that ("Claude Code keeps its own Linear
 * connector"). Undefined for an app without a connector, or one that listed no tools.
 */
export function connectorInstalledLine(installation: AppInstallation, service: string, agents: ProviderId[], own: AgentConnectors): string | undefined {
  const summary = connectorSummary(installation.connector)
  if (!summary) return undefined
  const keep = agents.filter((p) => connectorUseOf(installation, p, !!own[p]) === 'own')
  if (agents.length && keep.length === agents.length) {
    const names = keep.map((p) => AGENT_NAMES[p])
    const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
    return `${who} ${names.length > 1 ? 'keep their' : 'keeps its'} own ${service} connector`
  }
  return `The agent ${summary.charAt(0).toLowerCase()}${summary.slice(1)}`
}

/**
 * After an install (or an "Update app" that brought a connector), for an app with a connector: one toast saying what
 * the agent may now do through it (or that the agents keep their own), whose Review opens the installation's Connector tab.
 */
export async function announceInstalled(installation: AppInstallation, manifest: AppManifest, agents: ProviderId[], updated = false) {
  if (!manifest.mcp) return
  const own = await appsClient.agentConnectors(installation.id).catch(() => ({}))
  const line = connectorInstalledLine(installation, manifest.name, agents, own)
  if (!line) return
  // "Update app" that brought a connector: the same toast, named after each installation it reached.
  toast(updated ? `${installation.name} updated` : `${manifest.name} installed`, {
    toasterId: RENSHI_TOASTER,
    description: line,
    action: { label: 'Review', onClick: () => appViewActions()?.settings(installation.id, 'tab:connector') }
  })
}
