import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Duplex } from 'node:stream'
import * as drizzle from 'drizzle-orm'
import * as drizzleSqlite from 'drizzle-orm/node-sqlite'
import * as drizzleSqliteCore from 'drizzle-orm/sqlite-core'
import type { MailConnectionOptions, MailServers, ServerModule as ServerApi } from '@renshi/app-sdk/server'
import type { AppFetchResponse } from '../../shared'
import { DB_FILE, dbView, noAttach, type AppDb } from '../data/data'
import { closeAsar, guardSockets, guardSqlite, reportRefusals } from './guards'
import {
  appFetchRequest,
  asJson,
  describeExports,
  exportAt,
  fetchResponse,
  fromWireError,
  toWireError,
  type FromHost,
  type HostConfig,
  type Refusal,
  type ServerLists,
  type ToHost
} from './remote'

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
  const req: MailConnectionOptions = { protocol: options?.protocol, server: options?.server, user: options?.user, password: options?.password }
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

function load(config: HostConfig): unknown {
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
  exports = module.exports
  return describeExports(exports)
}

async function call(path: (string | number)[], args: unknown[]): Promise<unknown> {
  const { fn, self } = exportAt(exports, path)
  if (typeof fn !== 'function') throw new Error(`server.ts exports no function "${path.join('.')}".`)
  return asJson(await (fn as (...a: unknown[]) => unknown).apply(self, args))
}

function onMessage(message: ToHost) {
  switch (message.type) {
    case 'load':
      try {
        send({ type: 'loaded', exports: load(message.config) })
      } catch (err) {
        send({ type: 'load-failed', error: toWireError(err) })
      }
      return
    case 'call':
      calling.run(message.id, () => call(message.path, message.args)).then(
        (value) => send({ type: 'result', id: message.id, value }),
        (err: unknown) => send({ type: 'failed', id: message.id, error: toWireError(err) })
      )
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
