import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { codexTomlServers } from '../../../shared/core/codex-config'
import type { ProviderId } from '../../../shared/core/agents'
import { configSecrets, type ReportedServer } from '../../agents/main'
import type { McpPlace } from '../shared'

/** The agents' configuration files, read only: the servers they name before an agent runs, and which file names a server. */

/** An agent's own server as its files name it (`agentFileServers` of the apps feature). */
export interface FileServer {
  name: string
  url?: string
  /** "claude.ai" for its connectors. */
  from: string
}

export interface ConfigScope {
  provider: ProviderId
  /** The session's folder. */
  cwd: string
  /** The project's main checkout: Claude Code keeps the servers added for one project under it. */
  project: string
  /** The environment the agent runs with (Settings → Variables included): it may move the agent's files. */
  env: Record<string, string | undefined>
}

/** The file of the user's own servers: in the home folder, or where the agent's variable says. */
const AGENT_FILE: Record<ProviderId, { variable: string; home: string[]; name: string } | undefined> = {
  claude: { variable: 'CLAUDE_CONFIG_DIR', home: [], name: '.claude.json' },
  codex: { variable: 'CODEX_HOME', home: ['.codex'], name: 'config.toml' },
  copilot: { variable: 'COPILOT_HOME', home: ['.copilot'], name: 'mcp-config.json' },
  deepseek: undefined
}

/** Each agent's files in a project, from its root down to the folder it runs in. */
const PROJECT_FILES: Record<ProviderId, string[]> = {
  claude: ['.mcp.json'],
  codex: ['.codex/config.toml'],
  copilot: ['.mcp.json', '.github/mcp.json'],
  deepseek: []
}

/** The agents that read their files at their start only (Codex reads them again at each message). */
const READS_AT_START = new Set<ProviderId>(['claude', 'copilot'])

/** The agents that keep servers added for one project in their own file. */
const HAS_LOCAL = new Set<ProviderId>(['claude'])

const readText = (path: string): string => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

function readJson(path: string): Record<string, unknown> {
  try {
    return record(JSON.parse(readText(path) || '{}'))
  } catch {
    return {}
  }
}

function agentFile({ provider, env }: Pick<ConfigScope, 'provider' | 'env'>): { path: string; name: string; shown: string } | undefined {
  const file = AGENT_FILE[provider]
  if (!file) return undefined
  const dir = env[file.variable]
  return {
    path: join(dir || join(homedir(), ...file.home), file.name),
    name: file.name,
    shown: dir ? file.name : ['~', ...file.home, file.name].join('/')
  }
}

/** The project's files that exist, the closest to the session's folder first, up to the repository's root. */
function projectFiles({ provider, cwd }: ConfigScope): { path: string; servers: Record<string, unknown> }[] {
  const names = PROJECT_FILES[provider]
  if (!names.length) return []
  const folders = [cwd]
  while (!existsSync(join(folders.at(-1)!, '.git'))) {
    const up = dirname(folders.at(-1)!)
    // Not a repository: the folder alone.
    if (up === folders.at(-1)) {
      folders.length = 1
      break
    }
    folders.push(up)
  }
  return folders
    .flatMap((folder) => names.map((name) => join(folder, name)))
    .filter((path) => existsSync(path))
    .map((path) => ({
      path,
      servers: path.endsWith('.toml') ? Object.fromEntries(codexTomlServers(readText(path)).map((s) => [s.name, s])) : record(readJson(path).mcpServers)
    }))
}

/** Claude Code's servers added for this project alone, in its own file. */
const localServers = (scope: ConfigScope): Record<string, unknown> =>
  HAS_LOCAL.has(scope.provider) ? record(record(record(readJson(agentFile(scope)!.path).projects)[scope.project]).mcpServers) : {}

/** The servers of the agent's own file, when it is JSON. */
const ownJsonServers = (scope: ConfigScope): Record<string, unknown> => {
  const file = agentFile(scope)
  return file?.name.endsWith('.json') ? record(readJson(file.path).mcpServers) : {}
}

/**
 * The values the files give each server (arguments, variables, headers, addresses), by its name: its errors may not
 * repeat them, and not every agent reports them. Codex's come with its own list.
 */
export function fileSecrets(scope: ConfigScope): Map<string, string[]> {
  const secrets = new Map<string, string[]>()
  for (const servers of [ownJsonServers(scope), localServers(scope), ...projectFiles(scope).map((f) => f.servers)])
    for (const [name, server] of Object.entries(servers)) {
      const { url, args, env, headers } = record(server)
      secrets.set(name, [...(secrets.get(name) ?? []), ...configSecrets({ args, env, headers }), ...(typeof url === 'string' ? [url] : [])])
    }
  return secrets
}

const urlOf = (server: unknown) => {
  const { url } = record(server)
  return typeof url === 'string' ? { url } : {}
}

/**
 * The servers an agent's files name, each once: the project's, then the user's (`own`: the agent's own file). Their state is
 * not known. `claudeAi`: Claude Code is signed in with a Claude account, so its claude.ai connectors count.
 */
export function configuredServers(scope: ConfigScope, own: FileServer[], claudeAi: boolean): ReportedServer[] {
  const servers = new Map<string, ReportedServer>()
  const add = (name: string, from: ReportedServer['from'], extra: { url?: string }) => {
    if (!servers.has(name)) servers.set(name, { name, status: 'unknown', from, ...extra })
  }
  for (const [name, server] of Object.entries(localServers(scope))) add(name, 'user', urlOf(server))
  for (const file of projectFiles(scope)) for (const [name, server] of Object.entries(file.servers)) if (!record(server).off) add(name, 'project', urlOf(server))
  for (const s of own) {
    if (s.from !== 'claude.ai') add(s.name, 'user', s.url ? { url: s.url } : {})
    else if (claudeAi) add(s.name, 'claude.ai', {})
  }
  return [...servers.values()]
}

/** The file that sets a server of the user's, for its row: how it is called, and its path, which stays in main. */
export interface ServerFile {
  /** ".mcp.json in the project", "~/.claude.json". */
  shown: string
  place: Extract<McpPlace, { kind: 'agent-file' | 'project-file' }>
  path: string
}

export function serverFile(scope: ConfigScope, server: Pick<ReportedServer, 'name' | 'from'>): ServerFile | undefined {
  if (server.from === 'user') {
    const file = agentFile(scope)
    return file && { shown: file.shown, place: { kind: 'agent-file', name: file.name }, path: file.path }
  }
  if (server.from !== 'project') return undefined
  const file = projectFiles(scope).find((f) => Object.hasOwn(f.servers, server.name))
  if (!file) return undefined
  const inside = relative(scope.cwd, file.path)
  const name = basename(file.path)
  const above = inside.startsWith('..') || isAbsolute(inside)
  return {
    shown: `${name} in the project`,
    path: file.path,
    place: above ? { kind: 'agent-file', name } : { kind: 'project-file', name, path: inside.replaceAll('\\', '/') }
  }
}

/** The servers' part of the files a running agent does not read again, as a digest: it changed, a new process reads them. */
export function serversDigest(scope: ConfigScope): string {
  if (!READS_AT_START.has(scope.provider)) return ''
  const own = ownJsonServers(scope)
  const files = projectFiles(scope).map(({ path, servers }) => [path, servers])
  return createHash('sha256').update(JSON.stringify([own, localServers(scope), files])).digest('hex')
}
