import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Duplex } from 'node:stream'
import * as drizzle from 'drizzle-orm'
import * as drizzleSqlite from 'drizzle-orm/node-sqlite'
import * as drizzleSqliteCore from 'drizzle-orm/sqlite-core'
import * as zod from 'zod'
import type { AppSession, JobEnd, MailConnectionOptions, MailServers, ServerModule as ServerApi, SessionJob, ToolContext } from '@renshi/app-sdk/server'
import type { AppFetchResponse } from '../../shared'
import { settingValue } from '../../shared/setting-values'
import { DB_FILE, dbView, noAttach, type AppDb } from '../data/data'
import { closeAsar, guardSockets, guardSqlite, reportRefusals } from './guards'
import {
  appFetchRequest,
  asJson,
  describeExports,
  exportAt,
  fetchResponse,
  fromWireError,
  MCP_EXPORT,
  TOOL_CALL,
  toWireError,
  type FromHost,
  type HostConfig,
  type Refusal,
  type ServerLists,
  type ToHost,
  type ToolListing,
  type ToolOutcome,
  type WireContext
} from './remote'
import { listTools, ownTool, runTool, type Tools } from './tools-entry'

/**
 * The server host: one app's server.ts in a Node child of its own (process.ts forks it with ELECTRON_RUN_AS_NODE and
 * its tier's permission flags). Built by electron.vite.config.ts into `out/main/app-server-host.cjs` with Drizzle in it,
 * and left out of the asar so `--allow-fs-read` can name it. It loads the module main sends, answers calls by path, and
 * asks main for what stays there: fetch with the holder's keys, the notifications. A confined tier with no permission
 * model on refuses to run the app's code at all.
 */

const send = (message: FromHost) => process.send?.(message)

/**
 * Renshi's own Drizzle, so an app with tables needs no npm on this computer; date-fns, a module Renshi gives the pages
 * (`HOST_MODULES`, never installed for an app), which server.ts found in Renshi's own node_modules when it ran in main
 * (Odoo Project's does): a confined child cannot read those; and the mail libraries that speak over `mailConnection`
 * (`SERVER_PROVIDED` of build/packages.ts). Loaded on first use.
 */
const PROVIDED: Record<string, unknown> = {
  'drizzle-orm': drizzle,
  'drizzle-orm/node-sqlite': drizzleSqlite,
  'drizzle-orm/sqlite-core': drizzleSqliteCore,
  // The tools' `input` (an app's own servers): the zod Renshi checks it with and makes its JSON Schema with.
  zod,
  'zod/v4': zod,
  get 'date-fns'() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('date-fns') as unknown
  },
  get imapflow() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('imapflow') as unknown
  },
  get nodemailer() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('nodemailer') as unknown
  },
  get 'postal-mime'() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('postal-mime') as unknown
  }
}

let exports: unknown
/** The tools of the app's own servers, by server and name. */
let tools: Tools = new Map()
let lists: ServerLists = { projects: [], sessions: [] }
let ports: number[] = []
let nextFetch = 0
/** The call running now (main's id), whatever server.ts awaited or scheduled since: its notifications name it. */
const calling = new AsyncLocalStorage<number>()
const fetching = new Map<number, { resolve: (res: AppFetchResponse) => void; reject: (err: Error) => void }>()

function fetchInMain(input: string | URL, init?: RequestInit): Promise<Response> {
  const id = ++nextFetch
  return new Promise<AppFetchResponse>((resolve, reject) => {
    fetching.set(id, { resolve, reject })
    send({ type: 'fetch', id, req: appFetchRequest(input, init) })
  }).then(fetchResponse)
}

// ---- the session a call comes from (an app with `"session": true`) ----

let nextAsk = 0
/** What sessions' objects asked main, waiting. */
const asking = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>()
/** The jobs still running, by id: what resolves their `done`. */
const jobs = new Map<string, (end: JobEnd) => void>()
/** The running calls' signals. */
const signals = new Map<number, AbortController>()

function startedJob(id: string): SessionJob {
  return { id, done: new Promise((done) => jobs.set(id, done)), stop: () => void send({ type: 'stop-job', job: id }) }
}

/** The session as server.ts has it: every method asks main, which knows the session by its `grant` alone. */
function sessionOf({ grant, ...session }: NonNullable<WireContext['session']>): AppSession {
  const ask = <T>(ask: Record<string, unknown>) => {
    const id = ++nextAsk
    return new Promise<unknown>((resolve, reject) => {
      asking.set(id, { resolve, reject })
      send({ type: 'session', id, grant, ask: asJson(ask) })
    }) as Promise<T>
  }
  return {
    ...session,
    run: (command) => ask({ op: 'run', command }),
    variables: (environment) => ask({ op: 'variables', environment }),
    mark: () => ask({ op: 'mark' }),
    changedSince: (mark) => ask({ op: 'changedSince', mark }),
    oldTestBatches: (output) => ask({ op: 'oldTestBatches', output })
  }
}

function contextOf(id: number, { caller, session, asked }: WireContext): ToolContext {
  const controller = new AbortController()
  signals.set(id, controller)
  return { ...(session && { session: sessionOf(session) }), caller, signal: controller.signal, ...(asked && caller.kind === 'agent' && { asked: true }) }
}

/** Mail connections main signed in to, by this child's id for them (`mailConnection`). */
let nextMail = 0
const opening = new Map<number, { resolve: (stream: Duplex) => void; reject: (err: Error) => void }>()
const mails = new Map<number, MailStream>()
const finding = new Map<number, { resolve: (servers: MailServers) => void; reject: (err: Error) => void }>()

/**
 * What server.ts gets from `mailConnection`: a Duplex shaped as the socket ImapFlow and Nodemailer drive, over the
 * connection main keeps. Its bytes cross the IPC channel; `setTimeout` is kept here, as a socket's is.
 */
class MailStream extends Duplex {
  encrypted: boolean
  authorized: boolean
  private idle?: NodeJS.Timeout
  private idleMs = 0

  constructor(
    private readonly id: number,
    secure: boolean,
    /** Who main signed in as (\`MailConnection.user\`). */
    readonly user?: string,
    /** Where (\`MailConnection.server\`). */
    readonly server?: string
  ) {
    super({ allowHalfOpen: false })
    this.encrypted = secure
    this.authorized = secure
  }

  _read() {}

  _write(chunk: Buffer, _encoding: BufferEncoding, done: (err?: Error | null) => void) {
    this.touch()
    send({ type: 'mail-write', id: this.id, chunk })
    done()
  }

  _final(done: (err?: Error | null) => void) {
    send({ type: 'mail-end', id: this.id })
    done()
  }

  _destroy(err: Error | null, done: (err?: Error | null) => void) {
    clearTimeout(this.idle)
    if (mails.get(this.id) === this) {
      mails.delete(this.id)
      send({ type: 'mail-close', id: this.id })
    }
    done(err)
  }

  /** From main: the server's bytes. */
  received(chunk: Uint8Array) {
    this.touch()
    this.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength))
  }

  private touch() {
    clearTimeout(this.idle)
    if (this.idleMs > 0) this.idle = setTimeout(() => this.emit('timeout'), this.idleMs)
  }

  setTimeout(ms: number, onTimeout?: () => void) {
    this.idleMs = ms
    if (onTimeout) this.once('timeout', onTimeout)
    this.touch()
    return this
  }

  setKeepAlive() {
    return this
  }

  setNoDelay() {
    return this
  }

  ref() {
    return this
  }

  unref() {
    return this
  }
}

function mailConnection(options: MailConnectionOptions): Promise<Duplex> {
  const id = ++nextMail
  const req: MailConnectionOptions = {
    protocol: options?.protocol,
    server: options?.server,
    user: options?.user,
    password: options?.password,
    // SDK 1.6: whose keys (main checks it is one of the holder's accounts).
    ...(options?.account !== undefined && { account: options.account })
  }
  return new Promise((resolve, reject) => {
    opening.set(id, { resolve, reject })
    send({ type: 'mail-open', id, req })
  })
}

function mailServers(address: string): Promise<MailServers> {
  const id = ++nextMail
  return new Promise((resolve, reject) => {
    finding.set(id, { resolve, reject })
    send({ type: 'find-mail-servers', id, address: String(address) })
  })
}

function load(config: HostConfig): { exports: unknown; tools: Record<string, ToolListing> } {
  if (config.tier !== 'system' && !process.permission) {
    throw new Error(`Renshi did not start this app's server: it must run confined (${config.tier}) and Node's permission model is off.`)
  }
  if (config.tier !== 'system') closeAsar()
  lists = config.lists
  ports = config.refusedPorts
  const { dir, data } = config
  // Its own connection never attaches; below `system` an app's `node:sqlite` writes only in its data folder (in `files`
  // it reads any database, as it reads any file). No tier reaches Renshi's own ports.
  let open: (path: string, options?: { timeout?: number }) => DatabaseSync = (path, options) => {
    const db = new DatabaseSync(path, { ...options, limits: { attach: 0 } })
    noAttach(db)
    return db
  }
  // A preview's refusals go to main as they happen (check_app asks the user about them), caught by server.ts or not.
  const refused = config.reportRefusals ? (refusal: Refusal) => send({ type: 'refused', refusal }) : undefined
  if (refused) reportRefusals(refused)
  if (config.tier !== 'system') open = guardSqlite(data, refused, config.tier === 'files')
  guardSockets(() => ports, config.tier !== 'system' && config.noLocalSockets, refused)

  let db: AppDb | undefined
  const database = () => {
    if (db) return db
    const client = open(join(data, DB_FILE), { timeout: 5000 })
    client.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    return (db = dbView(client))
  }
  const dataDir = join(data, 'files')
  const api = {
    get db() {
      return database()
    },
    get sqlite() {
      return database().client
    },
    fetch: fetchInMain,
    mailConnection,
    mailServers,
    notifications: {
      sync: (list) => send({ type: 'notify', method: 'sync', value: asJson(list), call: calling.getStore() }),
      send: (one) => send({ type: 'notify', method: 'send', value: asJson(one), call: calling.getStore() })
    },
    projects: () => lists.projects,
    sessions: () => lists.sessions,
    // SDK 1.6: main fills them from the installation (`accountInfos`), never a secret.
    accounts: () => lists.accounts ?? [],
    setting: (id, project) => settingValue(lists.settings?.fields.find((f) => f.id === id), lists.settings?.values, project),
    tool: ownTool,
    dir,
    get dataDir() {
      mkdirSync(dataDir, { recursive: true })
      return dataDir
    }
  } satisfies ServerApi

  const fromApp = createRequire(join(dir, 'package.json'))
  const fromPackages = config.packages ? createRequire(config.packages) : undefined
  const require = (id: string) => {
    // `@vqa/server`: legacy vQA name, kept for apps written before the rename.
    if (id === '@renshi/server' || id === '@vqa/server') return api
    if (id in PROVIDED) return PROVIDED[id]
    try {
      return fromApp(id)
    } catch (err) {
      // A copy above the app's folder that a confined child may not read is not the app's either.
      const code = (err as NodeJS.ErrnoException).code
      if (!fromPackages || (code !== 'MODULE_NOT_FOUND' && code !== 'ERR_ACCESS_DENIED')) throw err
      return fromPackages(id)
    }
  }
  const module = { exports: {} as Record<string, unknown> }
  // The bundle is CommonJS for Node; it gets the require above instead of the file system's.
  new Function('module', 'exports', 'require', config.code)(module, module.exports, require)
  // The own servers' modules are no function of server.ts: a page reaches their tools only through `mcp`, checked.
  const { [MCP_EXPORT]: servers, ...rest } = module.exports
  exports = rest
  const listed = listTools(servers)
  tools = listed.tools
  return { exports: describeExports(exports), tools: listed.listing }
}

async function call(path: (string | number)[], args: unknown[], context: ToolContext | undefined): Promise<unknown> {
  if (path[0] === TOOL_CALL) {
    if (!context) throw new Error('A tool is called with its context.')
    return asJson((await runTool(tools, String(path[1]), String(path[2]), args[0], context)) satisfies ToolOutcome)
  }
  const { fn, self } = exportAt(exports, path)
  if (typeof fn !== 'function') throw new Error(`server.ts exports no function "${path.join('.')}".`)
  // The context is the last argument: after those the caller left out, when the function names them.
  const given = context ? [...args, ...Array<undefined>(Math.max(0, fn.length - 1 - args.length)), context] : args
  return asJson(await (fn as (...a: unknown[]) => unknown).apply(self, given))
}

function onMessage(message: ToHost) {
  switch (message.type) {
    case 'load':
      try {
        const { exports: described, tools: listing } = load(message.config)
        send({ type: 'loaded', exports: described, tools: listing })
      } catch (err) {
        send({ type: 'load-failed', error: toWireError(err) })
      }
      return
    case 'call': {
      const { id, context } = message
      calling
        .run(id, () => call(message.path, message.args, context && contextOf(id, context)))
        .finally(() => signals.delete(id))
        .then(
          (value) => send({ type: 'result', id, value }),
          (err: unknown) => send({ type: 'failed', id, error: toWireError(err) })
        )
      return
    }
    case 'abort':
      signals.get(message.id)?.abort()
      return
    case 'answered': {
      const waiting = asking.get(message.id)
      asking.delete(message.id)
      if (message.error) waiting?.reject(fromWireError(message.error))
      // Known here before anything else is read: its end may be the next message.
      else waiting?.resolve(message.job === undefined ? message.value : startedJob(message.job))
      return
    }
    case 'job-ended':
      jobs.get(message.job)?.(message.end)
      jobs.delete(message.job)
      return
    case 'ping':
      send({ type: 'pong' })
      return
    case 'fetched': {
      const waiting = fetching.get(message.id)
      fetching.delete(message.id)
      if (message.res) waiting?.resolve(message.res)
      else waiting?.reject(fromWireError(message.error ?? { message: 'fetch failed' }))
      return
    }
    case 'lists':
      lists = message.lists
      return
    case 'ports':
      ports = message.ports
      return
    case 'mail-opened': {
      const waiting = opening.get(message.id)
      opening.delete(message.id)
      if (!message.start) return waiting?.reject(fromWireError(message.error ?? { message: 'The mail connection failed.' }))
      const stream = new MailStream(message.id, !!message.secure, message.user, message.server)
      mails.set(message.id, stream)
      stream.received(message.start)
      if (waiting) waiting.resolve(stream)
      else stream.destroy()
      return
    }
    case 'mail-data':
      mails.get(message.id)?.received(message.chunk)
      return
    case 'mail-closed': {
      const stream = mails.get(message.id)
      mails.delete(message.id)
      if (!stream) return
      // Read to its end first: the stream closes itself once what came is read.
      if (message.error) stream.destroy(fromWireError(message.error))
      else stream.push(null)
      return
    }
    case 'mail-servers': {
      const waiting = finding.get(message.id)
      finding.delete(message.id)
      if (message.servers) waiting?.resolve(message.servers)
      else waiting?.reject(fromWireError(message.error ?? { message: 'No answer.' }))
      return
    }
  }
}

if (process.send) {
  process.on('message', onMessage)
  // Main gone: nothing will call again.
  process.on('disconnect', () => process.exit(0))
  // As in main before: an app's stray rejection or throw is logged, the server keeps running.
  process.on('unhandledRejection', (err) => console.error('Unhandled rejection in server.ts:', err))
  process.on('uncaughtException', (err) => console.error('Uncaught exception in server.ts:', err))
  send({ type: 'ready', confined: !!process.permission })
}
