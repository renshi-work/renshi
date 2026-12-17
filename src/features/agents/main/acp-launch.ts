import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { cmdShimTarget, findOnPath, isWindows, spawnable } from '../../../main/platform'
import { APP_SERVER_TIMEOUT_S, CONNECTOR_TIMEOUT_S, chatMcpServers, type AppServer } from '../../../shared/core/app-servers'
import { isNoProfile } from '../../../shared/core/no-profile'
import { AGENT_NAMES, PLAIN_SKILL_NAMES, connectionModel, sessionDefaults } from '../shared'
import { acpOutdated, nodeNeeded, type AcpAgent, type AcpContext, type AcpServer } from './acp-agents'
import { apiKeyConnection } from './connections'
import { agentsHost } from './host'
import { privateFolder } from './key-file'
import type { RunnerHost } from './runner'
import { runnablePath } from './status'

/** Everything one ACP agent process starts with. */
export interface AcpLaunch extends AcpContext {
  command: string
  args: string[]
  /** Folders reads go to without asking: the session's and the app repository (any profile). */
  readRoots: string[]
  /** Folders writes may go to without asking in Auto-accept edits: the session's and, with a profile, the app repository. */
  roots: string[]
  /** Where the MCP servers went: given at launch (`prepare`), or to give in `session/new`. */
  mcp: 'session' | 'launch'
  version: string
  /** The variables the descriptor added for this permission mode: a mode that changes them needs a new process. */
  agentVariables: Record<string, string>
  /** Removes the launch files (once the agent answered `initialize`, and when it stops). */
  dispose(): void
}

/** The CLI's `--version` line ('' when it printed nothing, as a Node too old for it does). */
function versionOf(command: string, args: string[], env: Record<string, string>): Promise<string> {
  const s = spawnable(command, args)
  return new Promise((done) => {
    execFile(s.command, s.args, { timeout: 15_000, encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: s.windowsVerbatimArguments, env }, (_err, stdout) =>
      done((stdout ?? '').trim().split(/\r?\n/)[0] ?? '')
    )
  })
}

/**
 * What to start for `agent` in the host's chat: its executable (a Node script on the user's own `node`, never
 * Electron's), checked against its minimum version; the session's variables; the chat's model, effort and permission
 * mode; the app's servers and connectors the chat's profile gets; and the agent's own launch files.
 */
export async function acpLaunch(agent: AcpAgent, host: RunnerHost): Promise<AcpLaunch> {
  const name = AGENT_NAMES[agent.id]
  const { session, chat } = host
  const installed = await runnablePath(agent.id)
  if (!installed) throw new Error(`${name} is not installed on this computer. Install it in Settings → Agents.`)

  // The connection set up in Settings → Agents: an API key replaces the user's own variables for it.
  const apiKey = apiKeyConnection(agent.id)
  const shellEnv = host.env()
  const env = agent.withConnection ? agent.withConnection(shellEnv, apiKey) : shellEnv
  // An agent built for Node must never run as Electron.
  delete env.ELECTRON_RUN_AS_NODE
  let command = installed
  let prefix: string[] = []
  if (agent.runtime === 'node' && isWindows) {
    // npm's `.cmd` shim runs `node <script>`: run the script on the user's node ourselves.
    const script = cmdShimTarget(installed)
    const node = script && (await findOnPath('node'))
    if (script && node) {
      command = node
      prefix = [script]
    }
  }

  const version = await versionOf(command, [...prefix, '--version'], env)
  switch (acpOutdated(agent, version)) {
    case 'node':
      throw new Error(`${name} did not start: it needs ${nodeNeeded(agent.nodeRange)}. Install the current Node.js, then send the message again.`)
    case 'agent':
      throw new Error(`This version of ${name} (${version}) is too old for Renshi: update it in Settings → Agents, then send the message again.`)
  }

  // Writes `.context` (briefing) and the `renshi` plugin (skills) for the agent about to start.
  host.prepareContext()
  const bare = isNoProfile(host.profile)
  const settings = agentsHost().settings()
  const defaults = sessionDefaults(settings, agent.id)
  // The same timeouts as the other agents' (`APP_SERVER_TIMEOUT_S`): tests, downloads and approvals wait long.
  const servers: AcpServer[] = (Object.entries(chatMcpServers(host.profile, host.mcpUrls)) as Array<[AppServer, string]>).map(([server, url]) => {
    const timeout = APP_SERVER_TIMEOUT_S[server]
    return { name: server, url, ...(timeout && { timeoutMs: timeout * 1000 }) }
  })
  // The installed apps' connectors: their Ask tools wait for the user in the app.
  for (const c of host.connectors().servers) servers.push({ name: c.name, url: c.url, timeoutMs: CONNECTOR_TIMEOUT_S * 1000 })
  const plain = join(host.skillsPluginDir(), 'plain', 'skills')
  const skillsDir = PLAIN_SKILL_NAMES[agent.id] && existsSync(plain) ? plain : join(host.skillsPluginDir(), 'skills')
  const appRepo = host.appRepository()

  // The launch files (DeepSeek's patch: the tool server's URLs with the chat's token): 0700 in Renshi's data folder, not
  // the shared temp folder, and removed once the agent has read them (AcpRunner, after `initialize`).
  const { dir: scratch, dispose } = privateFolder(agentsHost().keysFolder)
  const ctx: AcpContext = {
    cwd: session.cwd,
    model: connectionModel(settings.connections, agent.id, chat.model || defaults.model),
    effort: chat.effort || defaults.effort,
    permissionMode: chat.permissionMode,
    servers,
    skillsDir: !bare && existsSync(skillsDir) ? skillsDir : undefined,
    scratch,
    env,
    apiKey
  }
  try {
    const agentVariables = agent.env(ctx)
    const prepared: ReturnType<NonNullable<AcpAgent['prepare']>> = agent.prepare?.(ctx) ?? { args: [], mcp: 'session' }
    return Object.assign(ctx, {
      route: prepared.route,
      command,
      args: [...prefix, ...agent.args, ...prepared.args],
      env: { ...env, ...agentVariables },
      readRoots: [session.cwd, ...(appRepo ? [appRepo] : [])],
      roots: [session.cwd, ...(appRepo && !bare ? [appRepo] : [])],
      mcp: prepared.mcp,
      version,
      agentVariables,
      dispose
    })
  } catch (err) {
    dispose()
    throw err
  }
}
