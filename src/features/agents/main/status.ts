import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ProviderId } from '../../../shared/core/agents'
import {
  adoptUserPath,
  AGENT_PACKAGES,
  findOnPath,
  installCommand,
  locateTool,
  olderThan,
  packageNodeRange,
  runInTerminal,
  shellInvocation,
  spawnable,
  TOOL_BINARIES,
  updateCommand,
  versionNumber
} from '../../../main/platform'
import { errorMessage } from '../../../shared/core/errors'
import { activeConnection, connectionDef, outdatedTitle, type ProviderStatus } from '../shared'
import { connectionProblem, savedSecrets } from './connections'
import { copilotClient, copilotMismatch, stopCopilotClient } from './copilot-cli'
import { acpOutdated, nodeNeeded, type AcpAgent } from './acp-agents'
import { DEEPSEEK, DEEPSEEK_AUTH, DEEPSEEK_SAVED_KEY_WINS, readDeepseekCredential } from './deepseek'
import { agentsHost, whenConfigured } from './host'
import { MIN_VERSION, needsUpdateText, TESTED_VERSION } from './tested-versions'

const getSettings = () => agentsHost().settings()

function run(cmd: string, args: string[], timeout = 10_000): Promise<{ ok: boolean; out: string }> {
  const s = spawnable(cmd, args)
  return new Promise((resolve) => {
    execFile(
      s.command,
      s.args,
      { timeout, encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: s.windowsVerbatimArguments },
      (err, stdout, stderr) => {
        resolve({ ok: !err, out: `${stdout ?? ''}${stderr ?? ''}`.trim() })
      }
    )
  })
}

const API_PROVIDERS: Record<ProviderId, string> = { claude: 'Anthropic API', codex: 'OpenAI API', copilot: 'GitHub Copilot', deepseek: 'DeepSeek API' }

/** Facts shown when the agent uses a connection set up in the app rather than the CLI's login. */
function connectionFacts(provider: ProviderId, version: string | undefined): ProviderStatus['facts'] {
  const { def } = activeConnection(getSettings().connections, provider)
  return [
    version && { label: 'Version', value: version },
    { label: 'Provider', value: def.kind === 'api-key' ? API_PROVIDERS[provider] : def.label },
    { label: 'Auth', value: def.kind === 'api-key' ? 'API key in the keychain' : 'Set up in this app' }
  ].filter((f): f is { label: string; value: string } => !!f)
}

type Outdated = Pick<ProviderStatus, 'outdated' | 'detail' | 'updateCommand'>

/** The status of an agent too old for Renshi: what is installed, what is needed, and what updates that copy. */
const tooOld = (id: ProviderId, path: string, version: string | undefined, needed: string | undefined): Outdated => ({
  outdated: 'agent',
  detail: needsUpdateText(version, needed),
  updateCommand: updateCommand(id, path)
})

/** An install that cannot run for Renshi. `cli`: its sign-in is asked next, which tells it for Copilot (`copilotStatus`). */
async function outdatedInstall(id: ProviderId, path: string, version: string | undefined, cli: boolean): Promise<Outdated | undefined> {
  switch (id) {
    case 'copilot':
      if (cli) return undefined
      return cachedCopilotAuth(path, version, false).then(
        () => undefined,
        (err) => copilotOutdated(err, path, version)
      )
    case 'claude':
    case 'codex':
      return MIN_VERSION[id] && olderThan(version ?? '', MIN_VERSION[id]) ? tooOld(id, path, version, MIN_VERSION[id]) : undefined
    case 'deepseek':
      return acpStatusOutdated(DEEPSEEK, path, version)
  }
}

/** The installed CLI's state, then its connection's: the CLI's login, or what the app set up. */
async function agentStatus(
  id: ProviderId,
  missingHint: string,
  cliLogin: (path: string, version: string | undefined) => Promise<Omit<ProviderStatus, 'id' | 'installed' | 'connection' | 'secrets'>>
): Promise<ProviderStatus> {
  const connection = activeConnection(getSettings().connections, id).def
  const base = { id, connection: connection.id, secrets: savedSecrets(id) }
  const { path, missingOverride } = await locateTool(id)
  if (!path) {
    return {
      ...base,
      installed: false,
      detail: missingOverride ? `No executable at ${missingOverride}. Fix the path below.` : missingHint
    }
  }
  const version = (await run(path, ['--version'])).out.split(/\r?\n/)[0] || undefined
  const outdated = await outdatedInstall(id, path, version, connection.kind === 'cli')
  if (outdated) return { ...base, installed: true, path, version, ...outdated }
  if (connection.kind === 'cli') return { ...base, installed: true, path, version, ...(await cliLogin(path, version)) }
  const problem = connectionProblem(id)
  return {
    ...base,
    installed: true,
    path,
    version,
    loggedIn: !problem,
    detail: problem ?? `${connection.label} connected`,
    facts: problem ? undefined : connectionFacts(id, version)
  }
}

/** `claude auth status --json`: "claude.ai" + "max" -> "Claude Max account". */
function claudeLoginMethod(info: { authMethod?: string; subscriptionType?: string }): string | undefined {
  if (info.authMethod === 'claude.ai') {
    const plan = info.subscriptionType && `${info.subscriptionType.charAt(0).toUpperCase()}${info.subscriptionType.slice(1)}`
    return plan ? `Claude ${plan} account` : 'Claude account'
  }
  if (info.authMethod === 'console' || info.authMethod === 'api_key') return 'Claude Console account'
  return info.authMethod
}

const CLAUDE_API_PROVIDERS: Record<string, string> = {
  firstParty: 'Anthropic API',
  bedrock: 'Amazon Bedrock',
  vertex: 'Google Vertex AI',
  foundry: 'Microsoft Foundry'
}

function claudeStatus(): Promise<ProviderStatus> {
  return agentStatus('claude', 'Install the Claude Code CLI, or point to an existing install below.', async (path, version) => {
    const auth = await run(path, ['auth', 'status'])
    try {
      const info = JSON.parse(auth.out) as {
        loggedIn?: boolean
        authMethod?: string
        apiProvider?: string
        subscriptionType?: string
        email?: string
        orgName?: string
      }
      if (!info.loggedIn) return { loggedIn: false, detail: 'Not signed in to Claude Code' }
      const facts = [
        version && { label: 'Version', value: version },
        info.apiProvider && { label: 'Provider', value: CLAUDE_API_PROVIDERS[info.apiProvider] ?? info.apiProvider },
        claudeLoginMethod(info) && { label: 'Login method', value: claudeLoginMethod(info)! },
        info.orgName && { label: 'Organization', value: info.orgName },
        info.email && { label: 'Email', value: info.email }
      ].filter((f): f is { label: string; value: string } => !!f)
      return { loggedIn: true, detail: 'Connected', facts }
    } catch {
      // Older CLIs have no `auth status`; the first message will surface auth errors.
      return { detail: 'Installed', facts: version ? [{ label: 'Version', value: version }] : undefined }
    }
  })
}

/** The account `codex login` saved: auth.json in CODEX_HOME, its ChatGPT id token carrying email and plan. */
export function codexAccount(): { auth?: string; email?: string; plan?: string } {
  try {
    const home = process.env.CODEX_HOME || join(homedir(), '.codex')
    const file = JSON.parse(readFileSync(join(home, 'auth.json'), 'utf8')) as {
      auth_mode?: string
      OPENAI_API_KEY?: string | null
      tokens?: { id_token?: string }
    }
    const token = file.tokens?.id_token?.split('.')[1]
    const claims = token
      ? (JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as {
          email?: string
          'https://api.openai.com/auth'?: { chatgpt_plan_type?: string }
        })
      : {}
    const plan = claims['https://api.openai.com/auth']?.chatgpt_plan_type
    const chatgpt = file.auth_mode ? file.auth_mode.toLowerCase().includes('chatgpt') : !!token
    return {
      auth: chatgpt ? 'ChatGPT login' : file.OPENAI_API_KEY ? 'API key' : undefined,
      email: claims.email,
      plan: plan && `${plan.charAt(0).toUpperCase()}${plan.slice(1)}`
    }
  } catch {
    return {}
  }
}

function codexStatus(): Promise<ProviderStatus> {
  return agentStatus('codex', 'Install the Codex CLI, or point to an existing install below.', async (path, version) => {
    const auth = await run(path, ['login', 'status'])
    if (!auth.ok) return { loggedIn: false, detail: 'Not signed in to Codex' }
    const account = codexAccount()
    const facts = [
      version && { label: 'Version', value: version },
      { label: 'Provider', value: 'OpenAI' },
      account.plan && { label: 'Plan', value: account.plan },
      { label: 'Auth', value: account.auth ?? (auth.out.split(/\r?\n/)[0] || 'Signed in') },
      account.email && { label: 'Account', value: account.email }
    ].filter((f): f is { label: string; value: string } => !!f)
    return { loggedIn: true, detail: 'Connected', facts }
  })
}

/** Copilot CLI's `authType`, as the account table says it. */
const COPILOT_AUTH: Record<string, string> = {
  user: 'copilot login',
  'gh-cli': 'GitHub CLI (gh)',
  env: 'Token in the environment',
  token: 'Token',
  'api-key': 'API key',
  hmac: 'HMAC'
}

interface CopilotAuth {
  isAuthenticated: boolean
  authType?: string
  host?: string
  login?: string
  statusMessage?: string
}

/**
 * The CLI has no auth status command: its runtime is started headless for a moment and asked
 * (`auth.getStatus`), the way the agent itself will sign in.
 */
async function copilotAuth(path: string, env: Record<string, string>): Promise<CopilotAuth> {
  const client = copilotClient(path, env)
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      client.start().then(() => client.getAuthStatus()),
      new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('Timed out')), 15_000)))
    ])
  } finally {
    clearTimeout(timer)
    await stopCopilotClient(client, 1500)
  }
}

// Booting the runtime takes seconds, so its answer is kept per executable, version and
// Copilot/GitHub variables. A refresh only asks again after "not signed in" or a sign-in started
// in the app (for a while: the login finishes in a terminal); a check still running is shared.
let copilotAuthCache: { key: string; result: Promise<CopilotAuth>; pending: boolean; askAgain: boolean } | null = null
let copilotSignInAt = 0
const SIGN_IN_WINDOW = 10 * 60_000

function cachedCopilotAuth(path: string, version: string | undefined, refresh: boolean): Promise<CopilotAuth> {
  // What the agent runs with, minus a project: COPILOT_HOME, GH_TOKEN… set in Settings count.
  const env = agentsHost().agentEnv('', undefined, undefined)
  const vars = Object.entries(env).filter(([k]) => /^(COPILOT|GH|GITHUB)_/.test(k))
  const key = JSON.stringify([path, version, vars.sort(([a], [b]) => a.localeCompare(b))])
  const signingIn = Date.now() - copilotSignInAt < SIGN_IN_WINDOW
  const cached = copilotAuthCache?.key === key ? copilotAuthCache : null
  if (cached && (cached.pending || !(refresh && (cached.askAgain || signingIn)))) return cached.result
  const entry = { key, result: copilotAuth(path, env), pending: true, askAgain: false }
  entry.result.then(
    (auth) => Object.assign(entry, { pending: false, askAgain: !auth.isAuthenticated }),
    () => (entry.pending = false)
  )
  copilotAuthCache = entry
  return entry.result
}

/** The SDK speaks one version of the CLI's protocol: which side is behind is in the error it starts with. */
function copilotOutdated(err: unknown, path: string, version: string | undefined): Outdated | undefined {
  const mismatch = copilotMismatch(errorMessage(err))
  if (mismatch === 'agent') return tooOld('copilot', path, version, TESTED_VERSION.copilot)
  return mismatch && { outdated: mismatch, detail: `${['Copilot', versionNumber(version ?? '')].filter(Boolean).join(' ')} needs a newer version of Renshi.` }
}

function copilotStatus(refresh: boolean): Promise<ProviderStatus> {
  return agentStatus('copilot', 'Install the GitHub Copilot CLI, or point to an existing install below.', async (path, version) => {
    try {
      const auth = await cachedCopilotAuth(path, version, refresh)
      if (!auth.isAuthenticated) return { loggedIn: false, detail: auth.statusMessage || 'Not signed in to Copilot' }
      const host = auth.host && !/^https?:\/\/(www\.)?github\.com\/?$/.test(auth.host) ? auth.host : undefined
      const facts = [
        version && { label: 'Version', value: version },
        { label: 'Provider', value: 'GitHub Copilot' },
        { label: 'Auth', value: (auth.authType && COPILOT_AUTH[auth.authType]) || auth.authType || 'Signed in' },
        auth.login && { label: 'Account', value: auth.login },
        host && { label: 'Host', value: host }
      ].filter((f): f is { label: string; value: string } => !!f)
      return { loggedIn: true, detail: 'Connected', facts }
    } catch (err) {
      const outdated = copilotOutdated(err, path, version)
      if (outdated) return outdated
      // Another failure (an older CLI, a slow start): the first message will surface auth errors.
      console.warn('Copilot sign-in check failed:', err)
      return { detail: 'Installed', facts: version ? [{ label: 'Version', value: version }] : undefined }
    }
  })
}

/** An ACP agent's install that cannot run for Renshi (`acpOutdated`): installed but not usable until updated. */
async function acpStatusOutdated(agent: AcpAgent, path: string, version: string | undefined): Promise<Outdated | undefined> {
  const range = packageNodeRange(path, AGENT_PACKAGES[agent.id])
  const node = agent.runtime === 'node' ? await findOnPath('node') : undefined
  const outdated = acpOutdated(agent, version ?? '', { version: node ? (await run(node, ['--version'])).out : '', range })
  if (!outdated) return undefined
  if (outdated === 'agent') return tooOld(agent.id, path, version, agent.minVersion)
  return { outdated, detail: `Needs ${nodeNeeded(range ?? agent.nodeRange)}` }
}

/**
 * DeepSeek's CLI has no status command and cannot name the account: what it holds is read from the names in its
 * credentials file (`readDeepseekCredential`), never a value. On the API key connection, a key saved in DeepSeek's own
 * interface wins over Renshi's (checked with dsh 0.2.2): still usable, but the status says so (`attention`).
 */
async function deepseekStatus(): Promise<ProviderStatus> {
  const facts = (version: string | undefined, auth?: string) =>
    [version && { label: 'Version', value: version }, { label: 'Provider', value: 'DeepSeek' }, auth && { label: 'Auth', value: auth }].filter(
      (f): f is { label: string; value: string } => !!f
    )
  const credential = () => readDeepseekCredential(agentsHost().agentEnv('', undefined, undefined))
  const status = await agentStatus('deepseek', 'Install DeepSeek, or point to an existing install below.', async (_path, version) => {
    const held = credential()
    if (held.source) return { loggedIn: true, detail: 'Connected', facts: facts(version, DEEPSEEK_AUTH[held.source]) }
    // The file is there but could not be read: as Copilot when its check fails, the first message tells.
    if (held.unreadable) return { detail: 'Installed', facts: facts(version) }
    return { loggedIn: false, detail: 'Not signed in to DeepSeek', facts: facts(version) }
  })
  if (status.connection === 'account' || !status.installed || status.outdated) return status
  if (!status.loggedIn || !credential().savedKey) return status
  return {
    ...status,
    attention: DEEPSEEK_SAVED_KEY_WINS,
    facts: status.facts?.map((f) => (f.label === 'Auth' ? { ...f, value: DEEPSEEK_AUTH['saved-key'] } : f))
  }
}

let cache: Promise<ProviderStatus[]> | undefined
/** The statuses of the last look, once it answered (kept while a new one runs). */
let last: ProviderStatus[] | undefined
/** The executables and connections the last look was about. */
let watched: string | undefined
const lookedAt = (settings: { executables: unknown; connections: unknown }) => JSON.stringify([settings.executables, settings.connections])
// A changed executable path or connection invalidates the detected status.
whenConfigured((host) =>
  host.onSettingsChange((settings) => {
    if (watched === undefined || lookedAt(settings) === watched) return
    cache = last = watched = undefined
  })
)

/** Forgets the detected status, so the next check runs again (a secret was saved). */
export function invalidateProviderStatus() {
  cache = undefined
}

const statusListeners = new Set<(statuses: ProviderStatus[]) => void>()

/** Calls `listener` with the agents' statuses each time they were looked at (the model lists follow them). */
export function onProviderStatuses(listener: (statuses: ProviderStatus[]) => void) {
  statusListeners.add(listener)
}

export function providerStatuses(refresh = false): Promise<ProviderStatus[]> {
  if (!cache || refresh) {
    watched = lookedAt(agentsHost().settings())
    const look = adoptUserPath().then(() => Promise.all([claudeStatus(), codexStatus(), copilotStatus(refresh), deepseekStatus()]))
    cache = look
    void look.then(
      (statuses) => {
        noteConnections(statuses)
        // A look begun before a changed path or connection, or overtaken by a newer one, no longer tells.
        if (cache !== look) return
        last = statuses
        for (const listener of statusListeners) listener(statuses)
      },
      () => {}
    )
  }
  return cache
}

/** The installed version of an agent ("2.1.346") as the last look at it found it: no process is started. Undefined when it is not installed or not looked at yet. */
export function agentVersion(id: ProviderId): string | undefined {
  return versionNumber(last?.find((s) => s.id === id)?.version ?? '')
}

/** Looks again because an agent could not start, and shows it in the window too. Why it cannot run until an update, if so. */
async function lookAgain(id: ProviderId): Promise<string | undefined> {
  const statuses = await providerStatuses(true)
  agentsHost().statusesChanged(statuses)
  const status = statuses.find((s) => s.id === id)
  return status?.outdated && `${outdatedTitle(id, status.outdated)}. ${status.detail}`
}

/**
 * The agent's executable for a chat about to start (`providerPath`). One the last look found `outdated` is looked at
 * again (the user may have updated it since) and refused while it still is, rather than failing in its own words.
 */
export async function runnablePath(id: ProviderId): Promise<string | undefined> {
  if (last?.find((s) => s.id === id)?.outdated) {
    const problem = await lookAgain(id)
    if (problem) throw new Error(problem)
  }
  return providerPath(id)
}

/** An agent's SDK refusing the version that started: the CLI changed since the last look, or none had answered yet. */
const REFUSED_VERSION = /is too old to|protocol version mismatch/i

/** What to say of an agent that failed to start: that it needs an update when that is why (its status then says so too), else its own words. */
export async function startFailure(id: ProviderId, error: string): Promise<string> {
  if (!REFUSED_VERSION.test(error)) return error
  return (await lookAgain(id).catch(() => undefined)) ?? error
}

/** Which agents were usable at the last look (installed and signed in or set up), from the first look of a launch. */
let usable: Partial<Record<ProviderId, boolean>> | undefined

/** `agent_connected` when an agent becomes usable while the app runs (the user signed in or set it up), not at launch. */
function noteConnections(statuses: ProviderStatus[]) {
  const now = Object.fromEntries(statuses.map((s) => [s.id, s.installed && s.loggedIn !== false && !s.outdated])) as Partial<Record<ProviderId, boolean>>
  if (usable) {
    for (const s of statuses) {
      if (now[s.id] && !usable[s.id]) agentsHost().track('agent_connected', { agent: s.id, connection: s.connection, connection_kind: connectionDef(s.id, s.connection).kind })
    }
  }
  usable = now
}

/** The agent's executable, found the way its status finds it (never waits for a sign-in check). */
export async function providerPath(id: ProviderId): Promise<string | undefined> {
  await adoptUserPath()
  return (await locateTool(id)).path
}

/**
 * The agent's own sign-in. DeepSeek's CLI has none in the terminal: `dsh web` opens DeepSeek's interface in the browser,
 * where the user signs in (Settings → Account) or saves a key (Settings → Models).
 */
const SIGN_IN_ARGS: Record<ProviderId, string[]> = { claude: ['/login'], codex: ['login'], copilot: ['login'], deepseek: ['web'] }

/** Opens a terminal running the agent's own sign-in. */
export async function signIn(id: ProviderId): Promise<void> {
  if (id === 'copilot') copilotSignInAt = Date.now()
  const bin = (await providerPath(id)) ?? TOOL_BINARIES[id]
  await runInTerminal(shellInvocation(bin, SIGN_IN_ARGS[id]))
}

/**
 * Opens a terminal installing the agent CLI (the vendor's recommended command for this OS), or updating the copy Renshi
 * uses when one is installed: another copy beside it would leave an executable path set in Settings on the old one.
 */
export async function installAgent(id: ProviderId): Promise<void> {
  const path = await providerPath(id)
  await runInTerminal(path ? updateCommand(id, path) : installCommand(id))
}
