import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { killTree, spawnable } from '../../../../main/platform'
import { codexExecutable, withPathDirs } from '../codex-cli'
import { agentsHost } from '../host'
import { providerPath } from '../status'

interface Message {
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
  error?: { code?: number; message?: string }
}

/** JSON-RPC's code for a method the server does not have: an older Codex. */
export const METHOD_NOT_FOUND = -32601

/** A `codex app-server` of its own for a few questions: JSON-RPC, one message per line over stdio. */
export interface CodexAppServer {
  /** Rejects with Codex's own words (its JSON-RPC code as `rpcCode`), after `timeoutMs`, or when the process ends. */
  request<T>(method: string, params: unknown, timeoutMs: number): Promise<T>
  /** The first notification of `method` that `matches`, one already received included. */
  notification<T>(method: string, matches: (params: T) => boolean, timeoutMs: number): Promise<T>
  close(): void
}

/** An app-server for a chat (`codex-pages.ts`): the executable, env, folder and `-c` values its turns run with. */
export interface CodexAppServerLaunch {
  executable: string
  env: Record<string, string>
  cwd: string
  /** Before `app-server`: `-c` pairs. */
  args: string[]
  /** What it tells it can do on top of the experimental API (`extensions`). */
  capabilities?: Record<string, unknown>
}

/**
 * Starts the app-server of the installed Codex, in no project. It starts no conversation, so none of the user's MCP
 * servers or hooks. `signal` ends it. `launch`: a chat's instead, as its turns run (`path` is then unused).
 */
export async function openCodexAppServer(path: string, signal: AbortSignal, launch?: CodexAppServerLaunch): Promise<CodexAppServer> {
  signal.throwIfAborted()
  const { executable, pathDirs } = launch ? { executable: launch.executable, pathDirs: [] } : codexExecutable(path)
  const s = spawnable(executable, [...(launch?.args ?? []), 'app-server'])
  const child = spawn(s.command, s.args, {
    cwd: launch?.cwd ?? tmpdir(),
    env: launch?.env ?? withPathDirs(agentsHost().agentEnv('', undefined, undefined), pathDirs),
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
    windowsVerbatimArguments: s.windowsVerbatimArguments
  })

  let ended: Error | undefined
  let nextId = 0
  const replies = new Map<number, { resolve: (result: unknown) => void; reject: (err: Error) => void }>()
  const received: Message[] = []
  const listeners = new Set<{ take: (message: Message) => void; reject: (err: Error) => void }>()

  const end = (err: Error) => {
    if (ended) return
    ended = err
    for (const waiting of [...replies.values(), ...listeners]) waiting.reject(err)
    replies.clear()
    listeners.clear()
    signal.removeEventListener('abort', onAbort)
    killTree(child)
  }
  const onAbort = () => end(Object.assign(new Error('Stopped'), { name: 'AbortError' }))
  signal.addEventListener('abort', onAbort, { once: true })
  child.on('error', end)
  child.on('exit', () => end(new Error('Codex ended before it answered.')))
  // A write to a process that just ended: its exit tells.
  child.stdin.on('error', () => {})
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message: Message
    try {
      message = JSON.parse(line) as Message
    } catch {
      return
    }
    if (message.method !== undefined) {
      // A request of Codex's own (it has an id) is about a conversation, or a server's question: refused, so it waits for nothing.
      if (message.id !== undefined) return send({ id: message.id, error: { code: -32601, message: 'Renshi does not answer this here.' } })
      received.push(message)
      for (const listener of [...listeners]) listener.take(message)
      return
    }
    const reply = replies.get(message.id as number)
    if (!reply) return
    replies.delete(message.id as number)
    if (message.error) reply.reject(Object.assign(new Error(message.error.message || 'Codex refused.'), { rpcCode: message.error.code }))
    else reply.resolve(message.result)
  })

  const send = (message: object) => void child.stdin.write(`${JSON.stringify(message)}\n`)

  /** `work`, rejected after `timeoutMs`; `forget` drops what still waits. */
  const within = async <T>(work: Promise<T>, timeoutMs: number, forget: () => void): Promise<T> => {
    let timer: NodeJS.Timeout | undefined
    try {
      return await Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('Codex did not answer in time.')), timeoutMs)))])
    } finally {
      clearTimeout(timer)
      forget()
    }
  }

  const server: CodexAppServer = {
    request<T>(method: string, params: unknown, timeoutMs: number) {
      if (ended) return Promise.reject(ended)
      const id = ++nextId
      const reply = new Promise<unknown>((resolve, reject) => replies.set(id, { resolve, reject }))
      send({ id, method, params })
      return within(reply as Promise<T>, timeoutMs, () => void replies.delete(id))
    },
    notification<T>(method: string, matches: (params: T) => boolean, timeoutMs: number) {
      const fits = (message: Message) => message.method === method && matches(message.params as T)
      const past = received.find(fits)
      if (past) return Promise.resolve(past.params as T)
      if (ended) return Promise.reject(ended)
      let listener: { take: (message: Message) => void; reject: (err: Error) => void } | undefined
      const next = new Promise<T>((resolve, reject) => {
        listener = { take: (message) => fits(message) && resolve(message.params as T), reject }
        listeners.add(listener)
      })
      return within(next, timeoutMs, () => void listeners.delete(listener!))
    },
    close: () => end(new Error('Codex was closed.'))
  }
  try {
    // The account sessions are experimental: refused without this capability.
    const capabilities = { experimentalApi: true, ...launch?.capabilities }
    await server.request('initialize', { clientInfo: { name: 'renshi', title: 'Renshi', version: agentsHost().appVersion }, capabilities }, 20_000)
    send({ method: 'initialized' })
    return server
  } catch (err) {
    server.close()
    throw err
  }
}

/**
 * A short app-server in no project with a chat's env (its `CODEX_HOME`, its PATH), as its turns run: for a read of
 * Codex's own lists, such as its plugins (features/codex-plugins). Rejects when Codex is not installed.
 */
export async function openChatCodexAppServer(env: Record<string, string>, signal: AbortSignal): Promise<CodexAppServer> {
  const path = await providerPath('codex')
  if (!path) throw new Error('The Codex CLI is not installed on this machine.')
  const { executable, pathDirs } = codexExecutable(path)
  return openCodexAppServer(executable, signal, { executable, env: withPathDirs(env, pathDirs), cwd: tmpdir(), args: [] })
}
