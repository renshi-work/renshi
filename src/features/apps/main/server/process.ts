import { AsyncLocalStorage } from 'node:async_hooks'
import { fork, type ChildProcess } from 'node:child_process'
import { mkdirSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Duplex } from 'node:stream'
import type { MailConnectionOptions, MailServers } from '@renshi/app-sdk/server'
import type { AppFetchRequest, AppFetchResponse } from '../../shared'
import type { AppServerBuild } from '../build/compile'
import { linkLeaving } from '../build/links'
import { knownRefusal } from './needs'
import {
  fromWireError,
  refusalOf,
  remoteExports,
  toWireError,
  type ExportPath,
  type FromHost,
  type FromSchemaHost,
  type Refusal,
  type SchemaInput,
  type SchemaOutput,
  type ServerLists,
  type ServerTier,
  type ToHost,
  type ToSchemaHost,
  type WireError
} from './remote'

/**
 * An app's server.ts in a child process of its own, one per running holder (`host-entry.ts` inside), started on the
 * first call and stopped after `idleTimeout` with none. It is `child_process.fork` of Electron's own binary with
 * ELECTRON_RUN_AS_NODE, not a `utilityProcess`: Electron's utility processes ignore `--permission`, a RUN_AS_NODE
 * child enforces it in packaged builds too (the RunAsNode fuse stays on: electron-builder.yml). A call longer than its
 * timeout kills the child, its timers and sockets with it; the next call starts another.
 *
 * Tiers (`hostFlags`, `hostEnv`):
 * - `confined`: Node's permission model, reading only the entry, the app's folder, its packages and its data folder,
 *   writing only the data folder, no commands, workers, addons or WASI; the env is the locale's (`HostVariables`). The
 *   host's guards keep `node:sqlite` in the data folder (`guards.ts`).
 * - `files`: the same, with every file readable (a database elsewhere only read-only), still writing only its data.
 * - `system`: Node as main has it, minus Electron and main's memory; main's env without `ELECTRON_*` / `NODE_OPTIONS`.
 * In every tier sockets keep off Renshi's own ports. Which tier an app gets: `powers.ts`.
 */

export type { ServerTier }

export const CALL_TIMEOUT = 60_000
/** `background.run`: the notification center gives up on a check after 30 s, the check itself may finish later. */
export const BACKGROUND_TIMEOUT = 5 * 60_000
export const IDLE_TIMEOUT = 5 * 60_000
const START_TIMEOUT = 15_000

/** Inside a packaged build the entry is in `app.asar.unpacked` (electron-builder.yml `asarUnpack`): a real file. */
export const unpackedPath = (path: string) => path.replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')

/** A path and, when it differs (macOS's /var, /tmp), its real one: the permission model compares what it is given. */
function bothForms(path: string): string[] {
  try {
    const real = realpathSync(path)
    return real === path ? [path] : [path, real]
  } catch {
    return [path]
  }
}

export interface HostPaths {
  entry: string
  /** The app's folder. */
  dir: string
  /** Its packages' package.json (`AppPackages.manifest`); their folder is readable. */
  packages?: string
  data: string
}

/**
 * `--allow-net` where the Node running the child knows it (25 and later; the child is the same binary as main, or as the
 * tests'): there the permission model refuses every socket and DNS lookup without it, where Node 24 (Electron's now)
 * refuses none. The sockets are the guards' to refuse (`guardSockets`), on every Node alike.
 */
export const NET_FLAGS = process.allowedNodeEnvironmentFlags.has('--allow-net') ? ['--allow-net'] : []

/** The Node flags of a tier: one flag per path, so a comma in a path splits nothing. */
export function hostFlags(tier: ServerTier, paths: HostPaths): string[] {
  if (tier === 'system') return []
  const read = tier === 'files' ? ['*'] : [paths.entry, paths.dir, ...(paths.packages ? [dirname(paths.packages)] : []), paths.data].flatMap(bothForms)
  const write = bothForms(paths.data)
  return ['--permission', ...read.map((p) => `--allow-fs-read=${p}`), ...write.map((p) => `--allow-fs-write=${p}`), ...NET_FLAGS]
}

/**
 * Which of main's variables a child gets: `locale` (the locale's, and Windows' own two, without which it resolves no
 * name); `safe` (those, and where the user and the temporary files are, the command path: a preview's server.ts that
 * reads `process.env`, until the user allows it more); `main` (all of them but Electron's: `system`, or an installed
 * app's server.ts that reads `process.env`).
 */
export type HostVariables = 'locale' | 'safe' | 'main'

const LOCALE = /^(LANG|LC_\w+|TZ|SYSTEMROOT|WINDIR)$/i
const SAFE = /^(LANG|LC_\w+|TZ|SYSTEMROOT|WINDIR|HOME|USER|USERNAME|LOGNAME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|TMPDIR|TMP|TEMP|PATH|PATHEXT|COMSPEC|SHELL|NODE_ENV)$/i

/** The child's env (`HostVariables`), never Electron's. */
export function hostEnv(tier: ServerTier, env: NodeJS.ProcessEnv, variables: HostVariables = tier === 'system' ? 'main' : 'locale'): Record<string, string> {
  const set = tier === 'system' ? 'main' : variables
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (set === 'main' ? !/^ELECTRON_/i.test(name) && name.toUpperCase() !== 'NODE_OPTIONS' : (set === 'safe' ? SAFE : LOCALE).test(name)) out[name] = value
  }
  out.ELECTRON_RUN_AS_NODE = '1'
  return out
}

export interface ServerHostOptions {
  /** `app-server-host.cjs` (`unpackedPath` of where main's bundle sits). */
  entry: string
  /** The binary run as Node: Electron's own (main's `process.execPath`). */
  execPath?: string
  tier: ServerTier
  /** Which of main's variables below `system` (`HostVariables`): the locale's unless its server.ts reads `process.env`. */
  variables?: HostVariables
  /** A preview: below `system` also no address of this computer or its network, unix sockets, named pipes or UDP. */
  preview?: boolean
  /**
   * What its confinement refused, below `system` (a preview: check_app asks the user about it): told by the child as it
   * happens, and read from the errors of calls that failed on Node's permission model.
   */
  refused?(refusal: Refusal): void
  /** Before each start of the child (its packages' install scripts, for code the user trusts). */
  beforeStart?(): Promise<void>
  server: AppServerBuild
  data: string
  lists: () => ServerLists
  /** Renshi's own loopback ports, read at each start and call. */
  refusedPorts?: () => number[]
  /** Main's env, for `system` (and the locale's variables for the others). */
  env?: NodeJS.ProcessEnv
  /** `fetch` of `@renshi/server`: main fills the keys of this holder, never of one the child names. */
  fetch(req: AppFetchRequest): Promise<AppFetchResponse>
  /**
   * `mailConnection` of `@renshi/server`: a connection main signed in to with this holder's keys (`mail.ts` `openMail`).
   * Its bytes are relayed to the child; none when the host gives no mail.
   */
  mail?(req: MailConnectionOptions): Promise<{ socket: Duplex; start: Buffer; secure: boolean; user?: string; server?: string }>
  /** `mailServers` of `@renshi/server` (`mail-servers.ts`). */
  mailServers?(address: string): Promise<MailServers>
  /**
   * `notifications` of `@renshi/server`, run in the async context of the call it came during (the notification center's
   * check reads its own there). What it throws fails that call, as it threw inside server.ts when it ran in main.
   */
  notify(method: 'sync' | 'send', value: unknown): void
  callTimeout?: number
  idleTimeout?: number
  /** What server.ts prints; main's own output by default, as when it ran there. */
  output?(text: string, stream: 'stdout' | 'stderr'): void
}

export interface ServerHost {
  /** server.ts's exports, their functions async calls into the child. Starts it when needed. */
  exports(): Promise<Record<string, unknown>>
  call(path: ExportPath, args: unknown[], timeout?: number): Promise<unknown>
  /** `projects()` / `sessions()` changed (they are also sent before a call when they did). */
  pushLists(): void
  /** Stops the child; resolves once it is gone (its database is free to be replaced). */
  stop(): Promise<void>
  /** The running child's pid, if one runs. */
  readonly pid: number | undefined
}

interface Running {
  child: ChildProcess
  exports: Record<string, unknown>
  ports: number[]
  /** The lists the child has, as JSON. */
  lists: string
}

/** What the child tells itself as it happens (`guards.ts` `reportRefusals`): not taken again from the error. */
const TOLD: readonly Refusal['power'][] = ['commands', 'workers', 'inspector', 'addons', 'databases', 'sockets', 'udp']

/** Contexts of the latest calls kept for notifications sent after their call answered (a timer it started). */
const KEPT_CONTEXTS = 64

/** Mail connections one child may have open at once. */
export const MAIL_CONNECTIONS = 8

export function startServerHost(options: ServerHostOptions): ServerHost {
  const callTimeout = options.callTimeout ?? CALL_TIMEOUT
  const idleTimeout = options.idleTimeout ?? IDLE_TIMEOUT
  const ports = () => options.refusedPorts?.() ?? []
  let running: Promise<Running> | undefined
  let child: ChildProcess | undefined
  let nextId = 0
  let idle: NodeJS.Timeout | undefined
  let lists = ''
  const pending = new Map<number, { child: ChildProcess; resolve: (value: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }>()
  const contexts = new Map<number, <R>(fn: () => R) => R>()

  const post = (to: ChildProcess, message: ToHost) => {
    if (to.connected) to.send(message)
  }

  function kill(to: ChildProcess | undefined) {
    if (to && to.exitCode === null && to.signalCode === null) to.kill('SIGKILL')
  }

  const { tier } = options
  /** What the child says it was refused reaches main only as a real refusal could be (`knownRefusal`): it may post any. */
  const refused = (said: unknown) => {
    const refusal = tier !== 'system' ? knownRefusal(said) : undefined
    if (refusal) options.refused?.(refusal)
  }
  /** A call or load failed on Node's permission model (a file, WASI): the child told the rest as it happened. */
  const failedOn = (error: WireError) => {
    const refusal = options.refused && tier !== 'system' ? refusalOf(error) : undefined
    if (refusal && !TOLD.includes(refusal.power)) refused(refusal)
  }

  async function start(): Promise<Running> {
    await options.beforeStart?.()
    return spawn()
  }

  function spawn(): Promise<Running> {
    const { server, data } = options
    mkdirSync(data, { recursive: true })
    // Node's permission model follows a link inside an allowed folder out of it. The child cannot make one (refused);
    // one already there (a shell, the user) stops a confined start, and a `files` one in the only folder it writes.
    if (tier !== 'system') {
      for (const folder of tier === 'confined' ? [server.dir, data] : [data]) {
        const link = linkLeaving(folder)
        if (link) return Promise.reject(new Error(`Renshi did not start this app's server: ${join(folder, link)} is a link leading out of its folders.`))
      }
    }
    // Its real path: Node resolves the entry through each folder above it, which a confined child may not read.
    const entry = bothForms(options.entry).at(-1)!
    const paths: HostPaths = { entry, dir: server.dir, packages: server.packages?.manifest, data }
    const forked = fork(entry, [], {
      execPath: options.execPath ?? process.execPath,
      execArgv: hostFlags(tier, paths),
      env: hostEnv(tier, options.env ?? process.env, options.variables),
      cwd: data,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      serialization: 'advanced'
    })
    child = forked
    const out = options.output ?? ((text, stream) => (stream === 'stdout' ? process.stdout : process.stderr).write(text))
    forked.stdout?.on('data', (chunk: Buffer) => out(chunk.toString(), 'stdout'))
    forked.stderr?.on('data', (chunk: Buffer) => out(chunk.toString(), 'stderr'))

    return new Promise<Running>((resolve, reject) => {
      const given = ports()
      const timer = setTimeout(() => {
        kill(forked)
        reject(new Error(`The app's server did not start within ${Math.round(Math.max(START_TIMEOUT, callTimeout) / 1000)} s.`))
      }, Math.max(START_TIMEOUT, callTimeout))
      const fail = (err: Error) => {
        clearTimeout(timer)
        kill(forked)
        reject(err)
      }
      forked.on('error', fail)
      forked.on('message', (message: FromHost) => {
        switch (message.type) {
          case 'ready':
            // Fail closed here too: a confined tier without the permission model never gets the code.
            if (tier !== 'system' && !message.confined) return fail(new Error(`Renshi did not start this app's server: it must run confined (${tier}) and Node's permission model is off.`))
            {
              const now = options.lists()
              lists = JSON.stringify(now)
              post(forked, {
                type: 'load',
                config: {
                  tier,
                  code: server.code,
                  dir: server.dir,
                  packages: server.packages?.manifest,
                  data,
                  lists: now,
                  refusedPorts: given,
                  noLocalSockets: !!options.preview,
                  reportRefusals: !!options.refused && tier !== 'system'
                }
              })
            }
            return
          case 'loaded':
            clearTimeout(timer)
            resolve({ child: forked, exports: remoteExports(message.exports, (path, args) => call(path, args)), ports: given, lists })
            return
          case 'load-failed':
            failedOn(message.error)
            return fail(fromWireError(message.error))
          case 'result':
          case 'failed': {
            const waiting = pending.get(message.id)
            if (!waiting) return
            pending.delete(message.id)
            clearTimeout(waiting.timer)
            if (message.type === 'result') waiting.resolve(message.value)
            else {
              failedOn(message.error)
              waiting.reject(fromWireError(message.error))
            }
            settled()
            return
          }
          case 'fetch':
            options.fetch(message.req).then(
              (res) => post(forked, { type: 'fetched', id: message.id, res }),
              (err: unknown) => post(forked, { type: 'fetched', id: message.id, error: toWireError(err) })
            )
            return
          case 'refused':
            refused(message.refusal)
            return
          case 'mail-open':
          case 'mail-write':
          case 'mail-end':
          case 'mail-close':
          case 'find-mail-servers':
            relayMail(forked, message)
            return
          case 'notify': {
            const within = (message.call !== undefined && contexts.get(message.call)) || (<R>(fn: () => R) => fn())
            try {
              within(() => options.notify(message.method, message.value))
            } catch (err) {
              const waiting = message.call !== undefined ? pending.get(message.call) : undefined
              if (!waiting) return console.warn("An app's notifications:", err)
              pending.delete(message.call!)
              clearTimeout(waiting.timer)
              waiting.reject(err instanceof Error ? err : new Error(String(err)))
              settled()
            }
            return
          }
        }
      })
      forked.on('exit', (code, signal) => {
        for (const socket of mails.get(forked)?.values() ?? []) socket.destroy()
        mails.delete(forked)
        openings.delete(forked)
        fail(new Error(`The app's server stopped before it was ready (${signal ?? `exit code ${code}`}).`))
        if (child === forked) {
          child = undefined
          running = undefined
        }
        for (const [id, waiting] of pending) {
          if (waiting.child !== forked) continue
          pending.delete(id)
          clearTimeout(waiting.timer)
          waiting.reject(new Error(`The app's server stopped (${signal ?? `exit code ${code}`}).`))
        }
      })
    })
  }

  /** Each child's mail connections, by the child's id for them: main's signed-in sockets, their bytes relayed. */
  const mails = new Map<ChildProcess, Map<number, Duplex>>()
  /** The ids of each child's connections still signing in. */
  const openings = new Map<ChildProcess, Set<number>>()

  function relayMail(to: ChildProcess, message: Extract<FromHost, { type: 'mail-open' | 'mail-write' | 'mail-end' | 'mail-close' | 'find-mail-servers' }>) {
    const open = mails.get(to) ?? new Map<number, Duplex>()
    mails.set(to, open)
    const opening = openings.get(to) ?? new Set<number>()
    openings.set(to, opening)
    switch (message.type) {
      case 'find-mail-servers':
        if (!options.mailServers) return post(to, { type: 'mail-servers', id: message.id, error: { message: 'No mail here.' } })
        options.mailServers(String(message.address)).then(
          (servers) => post(to, { type: 'mail-servers', id: message.id, servers }),
          (err: unknown) => post(to, { type: 'mail-servers', id: message.id, error: toWireError(err) })
        )
        return
      case 'mail-open': {
        const id = message.id
        if (!options.mail) return post(to, { type: 'mail-opened', id, error: { message: 'No mail connection here.', code: 'MAIL_REFUSED' } })
        // Those still signing in count: a child opening many at once without waiting gets no more.
        if (open.size + opening.size >= MAIL_CONNECTIONS || open.has(id) || opening.has(id)) {
          return post(to, { type: 'mail-opened', id, error: { message: `At most ${MAIL_CONNECTIONS} mail connections at once.`, code: 'MAIL_REFUSED' } })
        }
        opening.add(id)
        options.mail(message.req).then(
          ({ socket, start, secure, user, server }) => {
            opening.delete(id)
            if (!to.connected || to.exitCode !== null || to.signalCode !== null) return socket.destroy()
            open.set(id, socket)
            post(to, { type: 'mail-opened', id, start, secure, user, server })
            socket.on('data', (chunk: Buffer) => post(to, { type: 'mail-data', id, chunk }))
            socket.resume()
            let error: WireError | undefined
            socket.on('error', (err) => (error = toWireError(err)))
            socket.on('close', () => {
              if (open.get(id) !== socket) return
              open.delete(id)
              post(to, { type: 'mail-closed', id, ...(error && { error }) })
            })
          },
          (err: unknown) => {
            opening.delete(id)
            post(to, { type: 'mail-opened', id, error: toWireError(err) })
          }
        )
        return
      }
      case 'mail-write':
        open.get(message.id)?.write(Buffer.from(message.chunk.buffer, message.chunk.byteOffset, message.chunk.byteLength))
        return
      case 'mail-end':
        open.get(message.id)?.end()
        return
      case 'mail-close': {
        const socket = open.get(message.id)
        open.delete(message.id)
        socket?.destroy()
        return
      }
    }
  }

  function settled() {
    if (pending.size) return
    clearTimeout(idle)
    idle = setTimeout(stop, idleTimeout)
    idle.unref()
  }

  function ensure(): Promise<Running> {
    clearTimeout(idle)
    if (!running) {
      const started = start()
      running = started
      // A start that failed is not kept: the next call tries again.
      started.catch(() => {
        if (running === started) running = undefined
        settled()
      })
    }
    return running
  }

  /** The lists, sent when they changed since the child last had them: `sessions()` is never older than the call. */
  function sendLists(run: Running) {
    const now = options.lists()
    const json = JSON.stringify(now)
    if (json === run.lists) return
    run.lists = json
    post(run.child, { type: 'lists', lists: now })
  }

  async function call(path: ExportPath, args: unknown[], timeout = path.join('.') === 'background.run' ? Math.max(BACKGROUND_TIMEOUT, callTimeout) : callTimeout): Promise<unknown> {
    // The caller's async context (the notification center's check), for what the child notifies during the call.
    const context = AsyncLocalStorage.snapshot()
    const run = await ensure()
    const now = ports()
    if (now.join() !== run.ports.join()) {
      run.ports = now
      post(run.child, { type: 'ports', ports: now })
    }
    sendLists(run)
    const id = ++nextId
    contexts.set(id, context)
    for (const old of contexts.keys()) {
      if (contexts.size <= KEPT_CONTEXTS) break
      contexts.delete(old)
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`server.ts took longer than ${Math.round(timeout / 1000)} s (${path.join('.')}): Renshi stopped it.`))
        // Its timers and sockets go with it; the next call starts it again.
        kill(run.child)
      }, timeout)
      pending.set(id, { child: run.child, resolve, reject, timer })
      try {
        post(run.child, { type: 'call', id, path, args })
      } catch (err) {
        pending.delete(id)
        clearTimeout(timer)
        reject(err instanceof Error ? err : new Error(String(err)))
        settled()
      }
    })
  }

  function stop(): Promise<void> {
    clearTimeout(idle)
    const was = child
    for (const socket of (was && mails.get(was)?.values()) || []) socket.destroy()
    child = undefined
    running = undefined
    for (const [id, waiting] of pending) {
      pending.delete(id)
      clearTimeout(waiting.timer)
      waiting.reject(new Error("The app's server was stopped."))
    }
    const gone = was && was.exitCode === null && was.signalCode === null ? new Promise<void>((resolve) => was.once('exit', () => resolve())) : Promise.resolve()
    kill(was)
    return gone
  }

  return {
    exports: async () => (await ensure()).exports,
    call,
    pushLists() {
      if (child) void running?.then(sendLists, () => {})
    },
    stop,
    get pid() {
      return child?.pid
    }
  }
}

/** Drizzle Kit's run on a schema.ts. */
export const SCHEMA_TIMEOUT = 20_000

/**
 * Drizzle Kit on an app's schema.ts in a one-shot child (`schema-entry.ts`), confined: it reads only its own entry and
 * writes nothing. What Drizzle Kit prints before it exits on a schema it refuses is the error.
 */
export function runSchema(options: { entry: string; execPath?: string; input: SchemaInput; timeout?: number; env?: NodeJS.ProcessEnv }): Promise<SchemaOutput> {
  const timeout = options.timeout ?? SCHEMA_TIMEOUT
  // Its real path: Node resolves the entry through each folder above it, which it may not read (macOS's /var).
  const entry = bothForms(options.entry).at(-1)!
  return new Promise((resolve) => {
    const child = fork(entry, [], {
      execPath: options.execPath ?? process.execPath,
      execArgv: ['--permission', `--allow-fs-read=${entry}`],
      env: hostEnv('confined', options.env ?? process.env),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      serialization: 'advanced'
    })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', (chunk: Buffer) => (said += chunk.toString()))
    let done = false
    const finish = (output: SchemaOutput) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      resolve(output)
    }
    const timer = setTimeout(() => finish({ error: `it took more than ${Math.round(timeout / 1000)} s to load.` }), timeout)
    child.on('error', (err) => finish({ error: err.message }))
    child.on('message', (message: FromSchemaHost) => {
      if (message.type === 'ready') {
        // Fail closed: schema.ts never reaches a child without the permission model.
        if (!message.confined) return finish({ error: "Renshi did not run it: Node's permission model is off." })
        if (child.connected) child.send({ type: 'schema', input: options.input } satisfies ToSchemaHost)
      } else if (message.type === 'schema-done') finish(message.output)
    })
    // Drizzle Kit prints what is wrong with a schema and exits ('close': once what it printed is read).
    child.on('close', () =>
      // eslint-disable-next-line no-control-regex
      finish({ error: said.replace(/\u001b\[[0-9;]*m/g, '').trim() || 'Drizzle refused it.' })
    )
  })
}
