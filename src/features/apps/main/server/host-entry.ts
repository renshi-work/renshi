import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import * as drizzle from 'drizzle-orm'
import * as drizzleSqlite from 'drizzle-orm/node-sqlite'
import * as drizzleSqliteCore from 'drizzle-orm/sqlite-core'
import type { ServerModule as ServerApi } from '@renshi/app-sdk/server'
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
 * Renshi's own Drizzle, so an app with tables needs no npm on this computer; and date-fns, a module Renshi gives the pages
 * (`HOST_MODULES`, never installed for an app), which server.ts found in Renshi's own node_modules when it ran in main
 * (Odoo Project's does): a confined child cannot read those. Loaded on first use.
 */
const PROVIDED: Record<string, unknown> = {
  'drizzle-orm': drizzle,
  'drizzle-orm/node-sqlite': drizzleSqlite,
  'drizzle-orm/sqlite-core': drizzleSqliteCore,
  get 'date-fns'() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('date-fns') as unknown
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
    notifications: {
      sync: (list) => send({ type: 'notify', method: 'sync', value: asJson(list), call: calling.getStore() }),
      send: (one) => send({ type: 'notify', method: 'send', value: asJson(one), call: calling.getStore() })
    },
    projects: () => lists.projects,
    sessions: () => lists.sessions,
    setting: (id, project) => settingValue(lists.settings?.fields.find((f) => f.id === id), lists.settings?.values, project),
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
