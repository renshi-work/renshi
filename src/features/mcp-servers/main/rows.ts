import type { ProviderId } from '../../../shared/core/agents'
import type { AppServer } from '../../../shared/core/app-servers'
import { hasAppTools } from '../../../shared/core/no-profile'
import type { AgentProfile } from '../../../shared/core/profiles'
import { AGENT_NAMES } from '../../agents/shared'
import type { ReportedServer } from '../../agents/main'
import type { ChatApp, ChatConnector } from '../../apps/main'
import { DEFAULT_SERVER, serverTitle } from '../../apps/shared'
import type { McpPlace, McpServerRow, McpStatus } from '../shared'
import type { ServerFile } from './config'
import { cleanCommand, cleanError, cleanHost } from './scrub'

/** The apps' servers an agent gets, and its own servers left out for them (`chatConnectors`). */
export interface Connectors {
  servers: Pick<ChatConnector, 'installationId' | 'server' | 'label' | 'app' | 'name' | 'building'>[]
  exclude: { name: string }[]
}

export interface RowsInput {
  provider: ProviderId
  profile: AgentProfile
  /** What the agent says of its servers ('unknown': it cannot say), null before it runs. */
  reported: ReportedServer[] | 'unknown' | null
  /** The servers its files name, for when it says nothing. */
  configured: ReportedServer[]
  /** The installed apps' servers, an app's together. */
  apps: ChatApp[]
  /** What the running agent was given; nothing before it runs. */
  given: Connectors | undefined
  /** What it is to have: `given`, or after a check what its next start gives. */
  connectors: Connectors
  /** How many tools the agent got from each of Renshi's servers it asked, by the name it knows them under. */
  listed: ReadonlyMap<string, number>
  /** The file that sets a server of the user's. */
  file(server: ReportedServer): ServerFile | undefined
  /** The agent works in the background: the new process that follows a changed choice waits for it. */
  background: boolean
  /** Values no error may repeat: the chat's, and those the files give each server, on top of what it reports of itself. */
  secrets: string[]
  fileSecrets: ReadonlyMap<string, string[]>
}

/** Renshi's own servers, in the order they show. */
const RENSHI: [AppServer, string][] = [['playwright', 'Browser'], ['qa', 'Renshi tools'], ['settings', 'Settings']]

/** What the user has to do something about: first in the list. */
const PROBLEMS = new Set<McpStatus>(['failed', 'needs-sign-in', 'key-refused', 'unreachable'])

const OWN_STATUS: Record<ReportedServer['status'], McpStatus> = {
  connected: 'connected',
  used: 'used',
  failed: 'failed',
  'needs-sign-in': 'needs-sign-in',
  connecting: 'checking',
  off: 'not-used',
  unknown: 'unknown'
}

/** The values a server's own errors may repeat: another's are not looked for, as they would take ordinary words with them. */
export const secretsOf = (s: ReportedServer, files: ReadonlyMap<string, string[]>): string[] => [...(s.secrets ?? []), ...(s.url ? [s.url] : []), ...(files.get(s.name) ?? [])]

const failed = (error: string | undefined) => (error ? `Failed. ${error}` : 'Failed')

/**
 * The list of a chat's MCP servers as the window gets it: the only place that builds its rows, from named fields, so no
 * address, argument, variable, header or folder goes out with them. A status is only what Renshi or the agent knows.
 */
export function mcpRows(input: RowsInput): McpServerRow[] {
  const { provider, profile, reported, given, connectors, listed } = input
  const agent = AGENT_NAMES[provider]
  const said = Array.isArray(reported) ? reported : []
  const clean = (s: ReportedServer) => cleanError(s.error, [...input.secrets, ...secretsOf(s, input.fileSecrets)])

  const ours = new Set([...connectors.servers, ...(given?.servers ?? [])].map((c) => c.name))
  /** Renshi's, or an app's, in what the agent reports. */
  function isRenshis(s: ReportedServer) {
    if (s.from !== 'agent') return false
    return (hasAppTools(profile) && RENSHI.some(([server]) => server === s.name)) || ours.has(s.name)
  }

  /** What the agent says of one of the servers Renshi gave it, when it could not reach it. */
  const failureOf = (name: string) => said.find((s) => s.name === name && isRenshis(s) && s.status === 'failed')

  const renshi = (hasAppTools(profile) ? RENSHI : []).map(([server, name]): McpServerRow => {
    const failure = failureOf(server)
    const tools = listed.get(server)
    return {
      id: `renshi:${server}`,
      name,
      owner: 'renshi',
      ...(failure
        ? { status: 'failed', reason: failed(clean(failure)), where: 'Comes with Renshi' }
        : tools === undefined
          ? { status: 'unknown' }
          : { status: 'connected', tools }),
      place: { kind: 'profile', profile: profile.id }
    }
  })

  // ---- the apps' servers ---------------------------------------------------
  type Which = Pick<ChatConnector, 'installationId' | 'server'>
  const same = (app: ChatApp) => (c: Which) => c.installationId === app.id && c.server === app.server
  const inUse = (app: ChatApp) => connectors.servers.find(same(app))
  const idOf = (installation: string, server: string) => `app:${installation}${server === DEFAULT_SERVER ? '' : `:${server}`}`
  /** A row that is not used, with the one used instead: it goes right after it, but an app's several servers stay together. */
  const instead = new Map<string, string>()

  const apps = input.apps.map((app): McpServerRow => {
    const connector = inUse(app)
    const id = idOf(app.id, app.server)
    // One of an app that comes with Renshi says so, whatever its state.
    const where = app.included
      ? 'Comes with Renshi'
      : `${app.app ? `A server of the app ${app.app}` : 'An app installed in Renshi'}${app.local ? ', on this computer' : ''}`
    const base = {
      id,
      name: app.label,
      ...(app.app && { app: app.app }),
      owner: 'app' as const,
      installation: app.id,
      place: { kind: 'app', installation: app.id } as McpPlace,
      ...(app.included && { where })
    }
    if (!connector && app.own) {
      if (!app.app) instead.set(id, `own:${app.own.name}`)
      // The running agent was given it and keeps it until its next start.
      const still = given?.servers.some(same(app))
      const when = !still ? 'Not used.' : input.background ? 'Not used once the background work ends.' : 'Not used from your next message.'
      return { ...base, status: 'not-used', reason: `${when} ${agent} uses its own ${app.own.name}.`, where }
    }
    switch (app.error) {
      case 'refused':
        return { ...base, status: 'key-refused', reason: `Key refused. ${app.service} did not accept the key of this app.`, where }
      case 'unreachable':
        return { ...base, status: 'unreachable', reason: `Unreachable. Renshi could not reach ${app.service}.`, where }
      case 'missing':
        return { ...base, status: 'missing', reason: `Missing. ${app.service} has no MCP server at this address.`, where }
      case undefined: {
        const failure = connector && failureOf(connector.name)
        if (failure) return { ...base, status: 'failed', reason: failed(clean(failure)), where, reconnects: true }
        const tools = connector && listed.get(connector.name)
        return tools === undefined ? { ...base, status: 'unknown' } : { ...base, status: 'connected', tools }
      }
      default:
        return { ...base, status: 'failed', reason: failed(cleanError(app.error, input.secrets)), where }
    }
  })
  // The app being built in the session: not installed, so there is no page for it yet.
  for (const c of connectors.servers.filter((s) => s.building)) {
    const tools = listed.get(c.name)
    const failure = failureOf(c.name)
    apps.push({
      id: idOf(c.installationId, c.server),
      name: c.label,
      ...(c.app && { app: c.app }),
      owner: 'app',
      ...(failure
        ? { status: 'failed', reason: failed(clean(failure)), where: 'The app being built in this session', reconnects: true }
        : tools === undefined
          ? { status: 'unknown' }
          : { status: 'connected', tools })
    })
  }

  // ---- the user's own ------------------------------------------------------
  const own = new Map<string, McpServerRow>()
  const addOwn = (s: ReportedServer, use: Partial<McpServerRow> = {}) => {
    if (own.has(`own:${s.name}`)) return
    own.set(`own:${s.name}`, { ...ownRow(s), ...use })
  }

  function ownRow(s: ReportedServer): McpServerRow {
    const status = OWN_STATUS[s.status]
    const file = input.file(s)
    const signsIn = status === 'needs-sign-in' && (s.from === 'user' || s.from === 'project')
    const place: McpPlace | undefined = s.from === 'claude.ai' ? { kind: 'claude.ai' } : signsIn ? { kind: 'sign-in' } : file?.place
    const what = cleanHost(s.url) ?? cleanCommand(s.command)
    const reason =
      status === 'failed'
        ? failed(clean(s))
        : status === 'needs-sign-in'
          ? signsIn
            ? 'Needs sign-in. Opens the browser.'
            : 'Needs sign-in'
          : status === 'not-used'
            ? s.offByRenshi
              ? `Turned off by Renshi, which could not tell it from ${agent}'s own.`
              : `Turned off in ${agent}.`
            : undefined
    return {
      id: `own:${s.name}`,
      name: s.name,
      owner: 'own',
      status,
      ...(s.status === 'connected' && s.tools !== undefined && { tools: s.tools }),
      ...(reason && { reason, where: OWNED_BY[s.from]?.(agent) ?? [what, file?.shown].filter(Boolean).join(' · ') }),
      ...(place && { place })
    }
  }

  // Left out of the chat because the user picked an app's server for this agent.
  for (const { name } of connectors.exclude) {
    const app = input.apps.find((a) => a.own?.name === name && inUse(a))
    const server = said.find((s) => s.name === name) ?? input.configured.find((s) => s.name === name)
    if (!app || !server) continue
    if (!app.app) instead.set(`own:${name}`, idOf(app.id, app.server))
    addOwn({ ...server, status: 'off' }, { reason: `Not used. ${agent} uses ${serverTitle(app)}, installed in Renshi.` })
  }
  for (const s of Array.isArray(reported) ? reported.filter((r) => !isRenshis(r)) : input.configured) addOwn(s)

  // ---- the order -----------------------------------------------------------
  const byName = (rows: McpServerRow[]) => rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
  const problem = (row: McpServerRow) => PROBLEMS.has(row.status)
  const all = [...apps, ...byName([...own.values()]), ...renshi]
  const ordered = [...byName(all.filter(problem)), ...all.filter((row) => !problem(row))]
  const moved = ordered.filter((row) => ordered.some((other) => other.id === instead.get(row.id)))
  return ordered.filter((row) => !moved.includes(row)).flatMap((row) => [row, ...moved.filter((m) => instead.get(m.id) === row.id)])
}

/** Who owns a server that is in no file of the user's. */
const OWNED_BY: Partial<Record<ReportedServer['from'], (agent: string) => string>> = {
  'claude.ai': () => 'A claude.ai connector',
  organization: () => 'Set by your organization',
  plugin: () => 'From a plugin',
  agent: (agent) => `Comes with ${agent}`
}
