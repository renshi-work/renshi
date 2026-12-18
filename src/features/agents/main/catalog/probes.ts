import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { query, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { spawnable } from '../../../../main/platform'
import { activeConnection, connectionModels, fieldValue } from '../../shared'
import type { CatalogProbe, CatalogProbes } from '../catalog'
import { claudeEnv, claudeLaunch } from '../claude'
import { accountCatalog, codexExecutable, withPathDirs, type CodexCatalogModel } from '../codex'
import { codexAccount } from '../codex-workspaces/account'
import { METHOD_NOT_FOUND, openCodexAppServer, type CodexAppServer } from '../codex-workspaces/app-server'
import { claudeConnection, codexConnection } from '../connections'
import { copilotClient, stopCopilotClient } from '../copilot-cli'
import { agentsHost } from '../host'
import { writeKeyFile } from '../key-file'
import { claudeModels, codexAppModels, codexModels, codexPolicy, copilotModels, type AgentList } from './lists'

/** The environment of an agent started for no project: the global variables only. */
const globalEnv = () => agentsHost().agentEnv('', undefined, undefined)

/** Claude Code's options for a list: the user's own setup without its hooks or MCP servers (they take seconds), nothing saved. */
export function claudeProbeOptions(apiKeyHelper?: string): Options {
  return {
    // Nothing of a project: a folder the CLI only starts in.
    cwd: tmpdir(),
    settingSources: ['user'],
    strictMcpConfig: true,
    settings: { disableAllHooks: true, ...(apiKeyHelper && { apiKeyHelper }) },
    persistSession: false
  }
}

/** Claude Code says what it runs when it starts (`initialize`), before any message: no tokens. */
const claudeProbe: CatalogProbe = {
  asks: () => true,
  async read({ path }, signal) {
    const connection = claudeConnection(globalEnv())
    const env = await claudeEnv(connection.env)
    signal.throwIfAborted()
    const keyFile = connection.key ? writeKeyFile(agentsHost().keysFolder, 'claude-key', connection.key) : undefined
    const controller = new AbortController()
    const stop = () => controller.abort()
    signal.addEventListener('abort', stop, { once: true })
    try {
      // A prompt that never comes: the process waits until it is stopped.
      const silence: AsyncIterable<SDKUserMessage> = {
        [Symbol.asyncIterator]: () => ({
          next: () => new Promise((resolve) => controller.signal.addEventListener('abort', () => resolve({ value: undefined, done: true }), { once: true }))
        })
      }
      const q = query({ prompt: silence, options: { ...claudeLaunch(path), ...claudeProbeOptions(keyFile?.command), env, abortController: controller } })
      const ended = (async () => {
        for await (const _ of q);
        throw new Error('Claude Code ended')
      })()
      ended.catch(() => {})
      try {
        return claudeModels(await Promise.race([q.initializationResult(), ended]))
      } finally {
        q.close()
      }
    } finally {
      signal.removeEventListener('abort', stop)
      controller.abort()
      keyFile?.dispose()
    }
  }
}

/** An error in the CLI's own words: the first line it printed, else the error's message. */
function cliError(err: Error, stderr: string): Error {
  const said = stderr.split('\n').map((line) => line.trim()).find(Boolean)
  return said ? new Error(said) : err
}

/** What `codex debug models` prints with `args`; rejects with Codex's words when it fails, undefined when it prints something else. */
function printedModels(path: string, args: string[], signal: AbortSignal): Promise<CodexCatalogModel[] | undefined> {
  const { executable, pathDirs } = codexExecutable(path)
  const s = spawnable(executable, ['debug', 'models', ...args])
  return new Promise((resolve, reject) => {
    execFile(
      s.command,
      s.args,
      { env: withPathDirs(globalEnv(), pathDirs), signal, timeout: 15_000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: s.windowsVerbatimArguments },
      (err, stdout, stderr) => {
        if (err) return reject(cliError(err, stderr))
        try {
          const models = (JSON.parse(stdout) as { models?: CodexCatalogModel[] } | null)?.models
          resolve(Array.isArray(models) && models.length ? models : undefined)
        } catch {
          resolve(undefined)
        }
      }
    )
  })
}

/** A Codex older than `model/list`: its JSON-RPC says it has no such method. */
const noSuchMethod = (err: unknown) =>
  err instanceof Error && ((err as { rpcCode?: unknown }).rpcCode === METHOD_NOT_FOUND || /unknown variant|method not found/i.test(err.message))

/** How long Codex gets for each page (it may ask OpenAI for the account's list). */
const PAGE_TIMEOUT_MS = 25_000

/** Every page of `model/list`, hidden models included. */
async function listedPages(server: CodexAppServer): Promise<unknown[]> {
  const pages: unknown[] = []
  let cursor: string | null = null
  do {
    const page: { nextCursor?: unknown } = await server.request('model/list', { includeHidden: true, ...(cursor && { cursor }) }, PAGE_TIMEOUT_MS)
    pages.push(page)
    cursor = typeof page?.nextCursor === 'string' && page.nextCursor && pages.length < 20 ? page.nextCursor : null
  } while (cursor)
  return pages
}

/** The list from `codex debug models`, for a Codex without `model/list`. */
async function debugModels(path: string, ownKey: boolean, signal: AbortSignal): Promise<AgentList | undefined> {
  const bundled = printedModels(path, ['--bundled'], signal)
  if (ownKey) return codexModels(await bundled, false)
  const [printed, own] = await Promise.all([printedModels(path, [], signal), bundled.catch(() => undefined)])
  return codexModels(accountCatalog(printed, own), true)
}

/**
 * Codex's own model picker's list (`model/list` of its app-server), with what its organization allows. Codex refreshes
 * its catalog from OpenAI for a ChatGPT sign-in only: with an API key the list says what it can run, not what the key
 * may (not complete); another service's models it does not know.
 */
const codexProbe: CatalogProbe = {
  asks() {
    const { def, connection } = activeConnection(agentsHost().settings().connections, 'codex')
    if (def.kind === 'cli') return true
    return def.kind === 'api-key' && !def.fields.some((f) => f.key === 'baseUrl' && fieldValue(connection, def, f))
  },
  async read({ path }, signal) {
    const ownKey = codexConnection().apiKey !== undefined || codexAccount().auth === 'API key'
    const server = await openCodexAppServer(path, signal)
    try {
      let pages: unknown[]
      try {
        pages = await listedPages(server)
      } catch (err) {
        if (noSuchMethod(err)) return await debugModels(path, ownKey, signal)
        throw err
      }
      const policy = codexPolicy(await server.request('configRequirements/read', undefined, PAGE_TIMEOUT_MS).catch(() => undefined))
      const list = codexAppModels(pages, !ownKey)
      return list && { ...list, ...(policy && { policy }) }
    } finally {
      server.close()
    }
  }
}

/** The models of a Copilot seat, from a runtime started for the question: no session. */
const copilotProbe: CatalogProbe = {
  asks: () => connectionModels(agentsHost().settings().connections, 'copilot').catalog,
  async read({ path }, signal) {
    const client = copilotClient(path, globalEnv(), tmpdir())
    let stopped: Promise<void> | undefined
    const stop = () => (stopped ??= stopCopilotClient(client))
    const abort = () => void stop()
    signal.addEventListener('abort', abort, { once: true })
    try {
      await client.start()
      return copilotModels(await client.listModels())
    } finally {
      signal.removeEventListener('abort', abort)
      await stop()
    }
  }
}

/** How each agent is asked. DeepSeek is not: its CLI answers only in a session, which it saves in the user's history. */
export const CATALOG_PROBES: CatalogProbes = {
  claude: claudeProbe,
  codex: codexProbe,
  copilot: copilotProbe,
  deepseek: null
}
