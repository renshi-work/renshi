import { randomUUID } from 'node:crypto'
import { statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, delimiter, dirname, join } from 'node:path'
import { Codex, type CodexOptions, type Input, type ModelReasoningEffort, type Thread, type ThreadItem } from '@openai/codex-sdk'
import { cmdShimTarget, isFile, isWindows } from '../../../main/platform'
import { AGENT_CONFIG_PATHS } from '../../../shared/core/agent-config-paths'
import type { PermissionMode } from '../../../shared/core/agents'
import { withTimeout } from '../../../shared/core/async'
import { APP_SERVER_TIMEOUT_S, CONNECTOR_TIMEOUT_S, bearerUrl, chatMcpServers, type AppServer } from '../../../shared/core/app-servers'
import { activeConnection, chatModel, CODEX_TOOL_NAMES, launchOptions } from '../shared'
import { agentCatalogs, completeList } from './catalog'
import { codexCallSays, codexMcpList, codexSignInUrl, type CodexCli } from './codex-mcp'
import { codexTurnFacts } from './codex-usage'
import { startCodexTurn } from './codex-workspaces/turns'
import { CODEX_KEY_VAR, codexConnection, connectionFingerprint } from './connections'
import { agentsHost } from './host'
import { resultContent, truncate, type ReportedServer, type Runner, type RunnerConnectors, type RunnerHost, type ToolResult } from './runner'
import { runnablePath } from './status'
import { mcpRowName } from './tool-rows'
import { briefedMessage } from './briefing'

const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

const WINDOWS_TARGETS: Record<string, { triple: string; pkg: string }> = {
  x64: { triple: 'x86_64-pc-windows-msvc', pkg: '@openai/codex-win32-x64' },
  arm64: { triple: 'aarch64-pc-windows-msvc', pkg: '@openai/codex-win32-arm64' }
}

/**
 * The executable to hand the Codex SDK, which spawns it without a shell. On Windows, npm installs
 * Codex as a `codex.cmd` shim that Node cannot spawn, so the native `codex.exe` is found inside
 * the npm package the way its own `bin/codex.js` does, with the folders it adds to the PATH (rg).
 * Elsewhere, and for a `codex.exe` already, the path is used as it is.
 */
export function codexExecutable(path: string): { executable: string; pathDirs: string[] } {
  const target = isWindows ? cmdShimTarget(path) : undefined
  if (!target) return { executable: path, pathDirs: [] }
  if (/\.exe$/i.test(target)) return { executable: target, pathDirs: [] }
  const platform = WINDOWS_TARGETS[process.arch]
  // <package>/bin/codex.js
  const root = basename(dirname(target)) === 'bin' ? dirname(dirname(target)) : undefined
  if (!platform || !root) return { executable: path, pathDirs: [] }
  const vendors = [join(root, 'vendor')]
  try {
    vendors.unshift(join(dirname(createRequire(join(root, 'package.json')).resolve(`${platform.pkg}/package.json`)), 'vendor'))
  } catch {
    /* older packages ship the binaries in their own vendor folder */
  }
  for (const vendor of vendors) {
    const dir = join(vendor, platform.triple)
    for (const [exe, extra] of [
      [join(dir, 'bin', 'codex.exe'), join(dir, 'codex-path')],
      [join(dir, 'codex', 'codex.exe'), join(dir, 'path')]
    ]) {
      if (isFile(exe)) return { executable: exe, pathDirs: isDir(extra) ? [extra] : [] }
    }
  }
  return { executable: path, pathDirs: [] }
}

/** A model of the Codex CLI's catalog, as `codex debug models` prints it. */
export interface CodexCatalogModel {
  slug: string
  display_name?: string
  visibility?: string
  priority?: number
}

/**
 * The account's catalog, from what `codex debug models` printed and the catalog bundled with the CLI. Offline and with
 * no saved catalog, Codex prints the bundled one and succeeds: the same list says nothing about the account.
 */
export function accountCatalog(printed: CodexCatalogModel[] | undefined, bundled: CodexCatalogModel[] | undefined): CodexCatalogModel[] | undefined {
  return printed && JSON.stringify(printed) === JSON.stringify(bundled) ? undefined : printed
}

/**
 * The account's models for `codexModelChoice`, from the agents' model lists (./catalog.ts): read again when they are old,
 * and before saying that `model` is not among them. Undefined when Codex cannot say (offline, a CLI without the command).
 */
async function accountModels(model: string): Promise<CodexCatalogModel[] | undefined> {
  const list = await completeList('codex', model)
  return (
    list && [
      ...list.models.map((m, priority) => ({ slug: m.id, display_name: m.label, visibility: 'list', priority })),
      ...(list.hidden ?? []).map((slug) => ({ slug, visibility: 'hide' }))
    ]
  )
}

/**
 * The model to run: the chat's when the account's catalog has it, else the catalog's first listed model, with the
 * notice saying so. Signed in with ChatGPT, the catalog is what OpenAI offers that account (by plan or workspace, not
 * the CLI's version: Codex 0.175 bundles gpt-6.1-sol, an account was still refused it), and OpenAI refuses any other
 * model ("The 'x' model is not supported when using Codex with a ChatGPT account"): the chat would fail every message.
 */
export function codexModelChoice(model: string, catalog: CodexCatalogModel[] | undefined): { model: string; notice?: string } {
  if (!catalog || catalog.some((m) => m.slug === model)) return { model }
  const listed = catalog.filter((m) => m.visibility === 'list').sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity))
  const fallback = listed[0]
  if (!fallback) return { model }
  return {
    model: fallback.slug,
    notice: `Codex does not offer the model "${model}" to this account: this chat runs on ${fallback.display_name || fallback.slug}.`
  }
}

/**
 * The variable Codex reads the chat's tool-server token from (`bearer_token_env_var`): set in the Codex CLI's env,
 * never in its shell's (`CODEX_OWN_KEYS`). The `-c` overrides go on `codex exec`'s command line, which other processes
 * can read, so the URLs there carry no token (`bearerUrl`).
 */
export const MCP_TOKEN_VAR = 'RENSHI_MCP_TOKEN'

/** The app's servers in Codex's config, with the timeouts their tools need and the chat's token (`token`) from `MCP_TOKEN_VAR`. */
export function codexMcpServers(servers: Partial<Record<AppServer, string>>, connectors: RunnerConnectors, token: string) {
  // Our own servers never need Codex's approval: their write tools ask the user in the app
  // (with exec's approval policy "never", Codex would otherwise refuse them).
  const own = { default_tools_approval_mode: 'approve', bearer_token_env_var: MCP_TOKEN_VAR } as const
  type Server = { url: string; tool_timeout_sec?: number; default_tools_approval_mode: 'approve'; bearer_token_env_var: string }
  const config: Record<string, Server | { enabled: false }> = {}
  for (const [name, url] of Object.entries(servers) as Array<[AppServer, string]>) {
    const timeout = APP_SERVER_TIMEOUT_S[name]
    config[name] = { url: bearerUrl(url, token), ...(timeout && { tool_timeout_sec: timeout }), ...own }
  }
  // The installed apps' connectors.
  for (const c of connectors.servers) config[c.name] = { url: bearerUrl(c.url, token), tool_timeout_sec: CONNECTOR_TIMEOUT_S, ...own }
  // The user's own connector to a service whose app connector they picked: off for this process only (a `-c` override).
  for (const own of connectors.exclude) if (!config[own.name]) config[own.name] = { enabled: false }
  return config
}

/**
 * The names Renshi puts in the Codex CLI's env for its own model access (the SDK's `apiKey` arrives as `CODEX_API_KEY`,
 * a provider connection's key as `CODEX_KEY_VAR`) and the tool server's token: Codex reads them, its shell never gets them.
 */
const CODEX_OWN_KEYS = ['CODEX_API_KEY', CODEX_KEY_VAR, MCP_TOKEN_VAR]

/**
 * OpenAI's own plugins for driving a browser or the computer, which the user may have turned on in `~/.codex`: off in
 * Renshi's processes, whose agents use Renshi's browsers. Subagents inherit it; one that is not installed is ignored.
 */
const OPENAI_BROWSER_PLUGINS = ['chrome@openai-bundled', 'browser@openai-bundled', 'computer-use@openai-bundled', 'unified-computer-use@openai-bundled']

/** The `config` the Codex SDK passes as `-c` overrides: the connection's provider, the shell's env, OpenAI's browsers off and the app's servers. */
export function codexConfig(connection: ReturnType<typeof codexConnection>, mcpServers: ReturnType<typeof codexMcpServers>): NonNullable<CodexOptions['config']> {
  return {
    ...(connection.config as NonNullable<CodexOptions['config']> | undefined),
    // The session's variables (API_KEY, AUTH_TOKEN…) are for the commands the agent runs, the tests above all:
    // never let Codex's name filter (*KEY*, *SECRET*, *TOKEN*) drop them from its shell. Only Renshi's own keys go.
    shell_environment_policy: { ignore_default_excludes: true, exclude: CODEX_OWN_KEYS },
    plugins: Object.fromEntries(OPENAI_BROWSER_PLUGINS.map((name) => [name, { enabled: false }])),
    // An empty table would go out as `-c mcp_servers={}` and replace the user's own servers: leave it out instead.
    ...(Object.keys(mcpServers).length ? { mcp_servers: mcpServers } : {})
  }
}

/**
 * Fast on or off in Codex's config. On: the `fast` service tier (OpenAI's `priority`). Off: the feature is turned off
 * for this process, so a `service_tier = "fast"` in the user's config.toml does not spend more of their plan in a chat
 * that shows Fast off; their `flex` tier stays, which `service_tier = "default"` would drop.
 */
export const codexSpeed = (fast: boolean): NonNullable<CodexOptions['config']> => (fast ? { service_tier: 'fast', features: { fast_mode: true } } : { features: { fast_mode: false } })

/** A TOML inline table from string pairs (JSON strings are valid TOML basic strings). */
const tomlTable = (pairs: Array<[string, string]>) => `{${pairs.map(([k, v]) => `${JSON.stringify(k)}=${v}`).join(', ')}}`

/**
 * Codex's sandbox for a permission mode. Full access runs unsandboxed. Every other mode runs in the `renshi` permission
 * profile: Codex's own workspace-write (`:workspace`: the folder, the temp folders, `.git` / `.codex` / `.agents`
 * kept) plus the agents' config (`AGENT_CONFIG_PATHS`, at the folder's top) and the `renshi` plugin read-only, the keys
 * folder (`keysFolder`: other agents' key files and launch files, which hold their chat's tool token) unreadable,
 * network on. No `sandboxMode` then: an explicit `--sandbox` outranks a profile. The tables go raw (`configOverrides`):
 * the SDK's `config` would split `.claude` into a dotted path.
 */
export function codexSandbox(
  mode: PermissionMode,
  pluginDir: string,
  keysFolder: string
): Pick<CodexOptions, 'config' | 'configOverrides'> & { sandboxMode?: 'danger-full-access' } {
  if (mode === 'bypass') return { sandboxMode: 'danger-full-access' }
  const roots = tomlTable(AGENT_CONFIG_PATHS.map((path) => [path, '"read"']))
  const filesystem = tomlTable([[':workspace_roots', roots], [pluginDir, '"read"'], [keysFolder, '"deny"']])
  return {
    config: { default_permissions: 'renshi' },
    configOverrides: [`permissions.renshi={extends=":workspace", filesystem=${filesystem}, network={enabled=true}}`]
  }
}

/** `env` with `dirs` first on its PATH (whatever the key's case on Windows). */
export function withPathDirs(env: Record<string, string>, dirs: string[]): Record<string, string> {
  if (!dirs.length) return env
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  return { ...env, [key]: [...dirs, env[key]].filter(Boolean).join(delimiter) }
}

/** How long a turn's end waits for the rollout file (under 20 ms for one of 4 MB). */
const ROLLOUT_TIMEOUT_MS = 2000

/**
 * Drives the Codex CLI installed on this machine through the Codex SDK, using the
 * connection set in Settings → Agents: the account `codex login` signed in with,
 * an OpenAI API key, or another OpenAI-compatible provider.
 *
 * `codex exec` cannot pause to ask for approval, so instead of prompting, the
 * chat's permission mode maps to Codex's sandbox: everything except
 * "bypass" confines writes to the project folder.
 */
export class CodexRunner implements Runner {
  private thread: Thread | null = null
  /** The connection `thread` was made on: another ChatGPT workspace may lack its model. */
  private threadOn = ''
  private abort: AbortController | null = null
  private disposed = false
  /** Codex numbers a turn's items from item_0 again in each `codex exec` run: the transcript ids get a per-turn prefix. */
  private turnId = ''
  /** This turn's message carries the briefing: told to the chat once Codex says the thread started. */
  private briefed = false
  /** Codex began another thread than the one it was to resume: the next message carries the briefing that one lacks. */
  private needsBriefing = false
  /** The CLI this chat runs, to ask it about its MCP servers. */
  private cli: CodexCli | null = null
  /** The user's MCP servers as Codex last listed them, and how each one's last call went. */
  private listed: ReportedServer[] | undefined
  private called = new Map<string, Pick<ReportedServer, 'status' | 'error'>>()

  constructor(private host: RunnerHost) {}

  private async ensureThread(): Promise<Thread> {
    const on = connectionFingerprint('codex')
    if (this.thread && this.threadOn === on) return this.thread
    const { session, chat } = this.host
    const installed = await runnablePath('codex')
    if (!installed) throw new Error('The Codex CLI is not installed on this machine.')
    const { executable, pathDirs } = codexExecutable(installed)
    // Its skills are listed in the instructions (chatBriefing), pointing into the `renshi` plugin's `skills/`.
    this.host.prepareContext()

    // The connection picked in Settings → Agents: `codex login`, an API key or another provider.
    const connection = codexConnection()
    const settings = agentsHost().settings()
    let wants = { ...chat, model: chatModel(settings, chat) }
    // On the `codex login` connection, OpenAI decides which models the account gets: checked before the first turn.
    if (activeConnection(settings.connections, 'codex').def.kind === 'cli') {
      // A session with a CODEX_HOME of its own is signed in on its own: the lists are not its account's.
      const sameHome = this.host.env().CODEX_HOME === agentsHost().agentEnv('', undefined, undefined).CODEX_HOME
      const choice = codexModelChoice(wants.model, sameHome ? await accountModels(wants.model) : undefined)
      if (choice.notice) this.host.notice('info', choice.notice)
      // Another model than the one picked: with the effort the picker showed, and without Fast, which costs more.
      if (choice.model !== wants.model) wants = { ...wants, ...launchOptions(settings, agentCatalogs(), wants), fast: false, model: choice.model }
    }
    // Effort and Fast fitted to the model that runs.
    const run = launchOptions(settings, agentCatalogs(), wants)

    const urls = this.host.mcpUrls
    const mcpServers = codexMcpServers(chatMcpServers(this.host.profile, urls), this.host.connectors(), urls.token)
    const sandbox = codexSandbox(chat.permissionMode, this.host.skillsPluginDir(), agentsHost().keysFolder)
    const env = withPathDirs({ ...this.host.env(), ...connection.env, [MCP_TOKEN_VAR]: urls.token }, pathDirs)
    this.cli = { executable, env, cwd: session.cwd, overrides: OPENAI_BROWSER_PLUGINS.map((name) => `plugins.${name}.enabled=false`) }
    const codex = new Codex({
      codexPathOverride: executable,
      apiKey: connection.apiKey,
      baseUrl: connection.baseUrl,
      env,
      // Added on top of the MCP servers in the user's ~/.codex/config.toml, which stay available.
      config: { ...codexConfig(connection, mcpServers), ...codexSpeed(run.fast), ...sandbox.config },
      configOverrides: sandbox.configOverrides
    })
    const options = {
      workingDirectory: session.cwd,
      skipGitRepoCheck: true,
      model: run.model,
      modelReasoningEffort: run.effort as ModelReasoningEffort | undefined,
      sandboxMode: sandbox.sandboxMode,
      approvalPolicy: 'never' as const,
      // Lets the agent reach a dev server on localhost from the shell (the `renshi` profile carries its own).
      networkAccessEnabled: true
    }
    this.thread = chat.providerSessionId
      ? codex.resumeThread(chat.providerSessionId, options)
      : codex.startThread(options)
    this.threadOn = on
    return this.thread
  }

  private handleItem(item: ThreadItem, done: boolean) {
    const ts = Date.now()
    switch (item.type) {
      case 'agent_message':
        if (item.text.trim()) {
          this.host.upsert({ id: `${this.turnId}-${item.id}`, kind: 'assistant', text: item.text, ts, streaming: !done }, { throttle: !done })
        }
        break
      case 'command_execution':
        this.tool(item.id, { name: CODEX_TOOL_NAMES.command_execution, input: { command: item.command } }, {
          status: item.status === 'in_progress' ? 'running' : item.status === 'failed' || (item.exit_code ?? 0) !== 0 ? 'error' : 'done',
          output: truncate(item.aggregated_output ?? '')
        })
        break
      case 'mcp_tool_call':
        if (done) {
          const said = codexCallSays(item.error?.message)
          if (said) this.called.set(item.server, said)
          this.reportMcpServers()
        }
        this.tool(item.id, { name: mcpRowName(item.server, item.tool), input: item.arguments }, {
          status: item.status === 'in_progress' ? 'running' : item.status === 'failed' ? 'error' : 'done',
          ...(item.error ? { output: item.error.message } : item.result && resultContent(item.result.content))
        })
        break
      case 'file_change':
        this.tool(item.id, { name: CODEX_TOOL_NAMES.file_change, input: { changes: item.changes } }, {
          status: item.status === 'failed' ? 'error' : 'done',
          output: item.changes.map((c) => `${c.kind} ${c.path}`).join('\n')
        })
        break
      case 'web_search':
        this.tool(item.id, { name: CODEX_TOOL_NAMES.web_search, input: { query: item.query } }, { status: done ? 'done' : 'running' })
        break
      case 'error':
        // A non-fatal error the turn carries on after (the SDK's `ErrorItem`), such as the warning on resuming with
        // another model: a quiet notice. Fatal ones come as `turn.failed` or `error` events and end the turn.
        if (done) this.host.notice('info', item.message)
        break
    }
  }

  /** Codex reports the whole call each time: its row while it runs, its end with the call as it finished. */
  private tool(itemId: string, call: { name: string; input: unknown }, state: Pick<ToolResult, 'output' | 'images'> & { status: 'running' | 'done' | 'error' }) {
    const id = `${this.turnId}-${itemId}`
    if (state.status === 'running') this.host.upsert({ id, kind: 'tool', ...call, status: 'running', ...(state.output !== undefined && { output: state.output }), ts: Date.now() })
    else this.host.toolEnded(id, { ...state, status: state.status, call })
  }

  /** The list with the last calls on it: Codex reports no connection, so a call is all that tells one. */
  private reportMcpServers() {
    this.host.setMcpServers(
      this.listed?.map((s) => {
        const call = this.called.get(s.name)
        if (!call || call.status === 'unknown' || s.status === 'off' || (s.status === 'needs-sign-in' && call.status === 'failed')) return s
        return { ...s, ...call }
      }) ?? 'unknown'
    )
  }

  async checkMcpServers() {
    if (!this.cli) return
    const listed = await codexMcpList(this.cli)
    if (this.disposed) return
    this.listed = listed
    this.reportMcpServers()
  }

  async signInMcpServer(name: string) {
    if (!this.cli) throw new Error('Codex is not running.')
    return codexSignInUrl(this.cli, name, () => {
      this.called.delete(name)
      void this.checkMcpServers()
    })
  }

  async send(text: string, images: string[] = []) {
    const abort = new AbortController()
    this.abort = abort
    // Waits while Codex changes workspace, so the turn starts in the new one.
    const ended = await startCodexTurn(abort.signal)
    if (abort.signal.aborted) {
      // Stopped while it waited: nothing was sent.
      ended()
      if (!this.disposed) this.host.turnEnded()
      return
    }
    try {
      const thread = await this.ensureThread()
      if (!this.listed) this.reportMcpServers()
      void this.checkMcpServers()
      const turn = this.turnInput(text, images)
      void this.runTurn(thread, turn, abort.signal).finally(ended)
    } catch (err) {
      ended()
      throw err
    }
  }

  private turnInput(text: string, images: string[]): Input {
    // Codex has no system-prompt option, so the briefing rides on a thread's first message.
    this.briefed = this.needsBriefing || !this.host.chat.providerSessionId
    const input = briefedMessage(this.host, text, this.briefed)
    this.turnId = randomUUID().slice(0, 8)
    // Images go as local files Codex attaches to the turn (it reads PNG, JPEG, GIF and WebP).
    return images.length ? [{ type: 'text', text: input }, ...images.map((path) => ({ type: 'local_image' as const, path }))] : input
  }

  private async runTurn(thread: Thread, input: Input, signal: AbortSignal) {
    let error: string | undefined
    const since = Date.now()
    try {
      const { events } = await thread.runStreamed(input, { signal })
      for await (const event of events) {
        switch (event.type) {
          case 'thread.started':
            this.threadStarted(event.thread_id)
            break
          case 'item.started':
          case 'item.updated':
            this.handleItem(event.item, false)
            break
          case 'item.completed':
            this.handleItem(event.item, true)
            break
          case 'turn.completed':
            // Codex also sends an `error` for each retry of a dropped connection ("Reconnecting... 2/5"): the turn got through.
            error = undefined
            // Input counts the cached tokens too, as for the other agents.
            this.host.addUsage({
              inputTokens: event.usage.input_tokens,
              outputTokens: event.usage.output_tokens,
              cacheReadTokens: event.usage.cached_input_tokens,
              cacheWriteTokens: event.usage.cache_write_input_tokens ?? 0
            })
            break
          case 'turn.failed':
            error = event.error.message
            break
          case 'error':
            error = event.message
            break
        }
      }
    } catch (caught) {
      const err = caught as { message?: string } | null | undefined
      // A failed turn ends the process with an error too ("Codex Exec exited with code 1: Reading prompt from
      // stdin..."): the turn's own message, sent before, is the one that says why.
      if (!signal.aborted) error ??= err?.message ?? String(err)
    } finally {
      this.abort = null
      // Before the turn ends: a message waiting for that goes out at once, and is the one to say again what a compaction dropped.
      if (!this.disposed) await this.readRollout(since)
      if (!this.disposed) this.host.turnEnded(error)
    }
  }

  /**
   * Codex says which thread each turn runs on. Another than the one to resume is a new one, begun without the briefing
   * (Codex 0.175 fails the turn instead when it cannot resume an id; older ones may not).
   */
  private threadStarted(id: string) {
    const starts = this.host.chat.providerSessionId !== id
    this.host.setProviderSessionId(id)
    if (this.briefed) {
      this.briefed = false
      this.needsBriefing = false
      this.host.briefingDelivered()
    } else if (starts) this.needsBriefing = true
  }

  /** From the thread's rollout file, which the CLI has written by the time the turn ends: the context's use, and a compaction since `since`. */
  private async readRollout(since: number) {
    const { chat } = this.host
    if (!chat.providerSessionId) return
    try {
      const { usage, compacted } = await withTimeout(codexTurnFacts(chat.providerSessionId, this.host.env(), since), ROLLOUT_TIMEOUT_MS, 'Reading the rollout file')
      if (this.disposed) return
      if (usage) this.host.setContextUsage(usage)
      if (compacted) this.host.compacted()
    } catch (err) {
      console.warn('Could not read the Codex rollout file:', err instanceof Error ? err.message : err)
    }
  }

  async interrupt() {
    this.abort?.abort()
  }

  dispose() {
    this.disposed = true
    this.abort?.abort()
  }
}
