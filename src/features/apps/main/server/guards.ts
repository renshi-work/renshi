import { realpathSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import dgram from 'node:dgram'
import dns from 'node:dns'
import net from 'node:net'
import sqlite, { type DatabaseSync as Database, type DatabaseSyncOptions } from 'node:sqlite'
import type { Refusal } from './remote'

/**
 * What Node's permission model leaves open to a confined app server (probed on Electron 45's Node 24): `node:sqlite`
 * opens and attaches any file, and sockets reach any port, Renshi's own included. The host closes those by hand before
 * app code runs, by replacing the builtins' objects (the originals stay in this closure; `process.binding` is denied
 * under `--permission`). A seat belt on a seat belt, as Node calls its model: it holds against code that names a
 * builtin to use it, not against a hole in Node.
 */

/**
 * Electron's Node reads inside any .asar archive past the permission model (its `fs` patch and
 * `process._linkedBinding('electron_common_asar')` use the archive reader of their own): a child under the model loses
 * both before app code runs, `process.noAsar` set for good.
 */
export function closeAsar() {
  delete (process as { _linkedBinding?: unknown })._linkedBinding
  Object.defineProperty(process, 'noAsar', { value: true, writable: false, configurable: false, enumerable: true })
}

const SQLITE_OK = 0
const SQLITE_DENY = 1
const SQLITE_ATTACH = 24
const SQLITE_DETACH = 25

export function refusal(what: string, who = "an app's server"): Error {
  return Object.assign(new Error(`Renshi does not let ${who} ${what}.`), { code: 'ERR_ACCESS_DENIED' })
}

function within(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** The real path of a file that may not exist yet (its folder's real path, then its name). */
function realTarget(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    const parent = dirname(path)
    return parent === path ? path : resolve(realTarget(parent), relative(parent, path))
  }
}

/** Opens a connection that can never attach, whatever its SQL or later calls. */
type Opener = (path: string, options?: DatabaseSyncOptions) => Database

/**
 * `node:sqlite` keeps to the data folder: `DatabaseSync` and `backup` take only paths inside it (or `:memory:`), every
 * connection refuses ATTACH (so `VACUUM INTO`) through an authorizer the app cannot replace or lose on `open()`, and
 * extensions stay off. `readElsewhere` (tier `files`, which reads every file): a database elsewhere opens `readOnly`.
 * Returns how the host opens its own connection.
 */
export function guardSqlite(data: string, refused?: (refusal: Refusal) => void, readElsewhere = false): Opener {
  const Original = sqlite.DatabaseSync
  const proto = Original.prototype
  const { setAuthorizer, open } = proto
  const backup = sqlite.backup
  const root = realTarget(data)

  const lock = (db: Database) => {
    setAuthorizer.call(db, (action: number) => (action === SQLITE_ATTACH || action === SQLITE_DETACH ? SQLITE_DENY : SQLITE_OK))
    db.limits.attach = 0
  }
  const checked = (path: unknown, what: string, readOnly = false): unknown => {
    if (path === ':memory:' || path === '') return path
    const file = path instanceof URL ? fileURLToPath(path) : Buffer.isBuffer(path) ? path.toString() : typeof path === 'string' ? path : undefined
    // A `file:` name is a SQLite URI: its options could name another file or VFS.
    if (file === undefined || /^file:/i.test(file) || !(within(root, realTarget(resolve(file))) || (readOnly && readElsewhere))) {
      refused?.({ power: 'databases', detail: String(path) })
      throw refusal(`${what} a database outside its data folder (${String(path)})`)
    }
    return path
  }

  const opener: Opener = (path, options) => {
    const db = Reflect.construct(Original, [path, { ...options, allowExtension: false, limits: { ...options?.limits, attach: 0 } }]) as Database
    if (db.isOpen) lock(db)
    return db
  }

  // The constructor the app gets: its instances are the originals' (instanceof, Drizzle), but no path leads back to
  // the unchecked one (`db.constructor` and the prototype's name this one).
  function DatabaseSync(this: unknown, path: unknown, options?: DatabaseSyncOptions) {
    if (!new.target) throw new TypeError("Class constructor DatabaseSync cannot be invoked without 'new'")
    checked(path, 'open', options?.readOnly === true)
    const db = Reflect.construct(Original, [path, { ...options, allowExtension: false, limits: { ...options?.limits, attach: 0 } }], new.target) as Database
    if (db.isOpen) lock(db)
    return db
  }
  DatabaseSync.prototype = proto
  Object.defineProperty(proto, 'constructor', { value: DatabaseSync, writable: true, configurable: true })
  proto.setAuthorizer = function () {
    throw refusal('replace its database authorizer')
  }
  proto.open = function (this: Database) {
    open.call(this)
    lock(this)
  }
  const guarded = sqlite as unknown as Record<string, unknown>
  guarded.DatabaseSync = DatabaseSync
  guarded.backup = (db: Database, path: unknown, options?: object) => backup(db, checked(path, 'write') as string, options)
  syncBuiltinESMExports()
  return opener
}

const LOCAL = new net.BlockList()
LOCAL.addSubnet('127.0.0.0', 8, 'ipv4')
LOCAL.addAddress('0.0.0.0', 'ipv4')
LOCAL.addAddress('::1', 'ipv6')
LOCAL.addAddress('::', 'ipv6')

/** 127/8, ::1, the unspecified addresses (which reach this computer), in any IPv6 spelling (BlockList maps ::ffff:7f00:1). */
export function isLocalAddress(address: string): boolean {
  const plain = address.replace(/^\[|\]$/g, '')
  const family = net.isIP(plain)
  return family !== 0 && LOCAL.check(plain, family === 4 ? 'ipv4' : 'ipv6')
}

const PRIVATE = new net.BlockList()
for (const [address, bits] of [['127.0.0.0', 8], ['0.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16], ['100.64.0.0', 10]] as const) {
  PRIVATE.addSubnet(address, bits, 'ipv4')
}
for (const [address, bits] of [['::1', 128], ['::', 128], ['fc00::', 7], ['fe80::', 10]] as const) PRIVATE.addSubnet(address, bits, 'ipv6')

/**
 * This computer's addresses and its network's: loopback, unspecified, private (10/8, 172.16/12, 192.168/16), link-local
 * (169.254/16, cloud metadata included; fe80::/10), shared (100.64/10, VPNs like Tailscale) and unique local (fc00::/7).
 */
export function isPrivateAddress(address: string): boolean {
  const plain = address.replace(/^\[|\]$/g, '')
  const family = net.isIP(plain)
  return family !== 0 && PRIVATE.check(plain, family === 4 ? 'ipv4' : 'ipv6')
}

type Lookup = (hostname: string, options: dns.LookupOptions, callback: (err: Error | null, address: string | dns.LookupAddress[], family?: number) => void) => void

interface ConnectTarget {
  path?: unknown
  port?: unknown
  host?: unknown
  lookup?: Lookup
}

/**
 * Sockets keep away from Renshi's own ports (`ports()`, read at each connect): a TCP connection to one of them on this
 * computer is refused, by address or by a name that resolves here; `noLocal` (a preview) also refuses any address of
 * this computer or its network (`isPrivateAddress`), unix sockets, named pipes and UDP, and tells what it refused.
 * Every TCP or IPC connection (net, tls, http, fetch) goes through `net.Socket.prototype.connect`.
 */
export function guardSockets(ports: () => number[], noLocal: boolean, refused?: (refusal: Refusal) => void) {
  const connect = net.Socket.prototype.connect
  const refusedPort = (port: number) => refusal(`connect to Renshi's own port ${port}`)
  const refusedLocal = (where: string) => {
    refused?.({ power: 'network', detail: where })
    return refusal(`connect to this computer or its local network (${where})`)
  }

  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = args[0]
    // net.connect hands over its arguments already normalized: [options, listener].
    const target: ConnectTarget | undefined = Array.isArray(first)
      ? (first[0] as ConnectTarget)
      : first && typeof first === 'object'
        ? (first as ConnectTarget)
        : typeof first === 'string' && !/^\d+$/.test(first)
          ? { path: first }
          : { port: first, host: typeof args[1] === 'string' ? args[1] : undefined }
    if (target?.path != null) {
      if (noLocal) {
        refused?.({ power: 'sockets', detail: String(target.path) })
        throw refusal(`connect to a local socket or pipe (${String(target.path)})`)
      }
    } else if (target) {
      const port = Number(target.port)
      const own = ports().includes(port)
      if (own || noLocal) {
        const host = typeof target.host === 'string' && target.host ? target.host : 'localhost'
        // Renshi's own port first: nothing the user could allow, so not told.
        const refusedHere = (address: string) => (own && isLocalAddress(address) ? refusedPort(port) : noLocal && isPrivateAddress(address) ? refusedLocal(`${host}:${port}`) : undefined)
        if (net.isIP(host.replace(/^\[|\]$/g, ''))) {
          const stop = refusedHere(host)
          if (stop) throw stop
        } else {
          const lookup: Lookup = target.lookup ?? (dns.lookup as unknown as Lookup)
          target.lookup = (hostname, options, callback) =>
            lookup(hostname, options, (err, address, family) => {
              const all = Array.isArray(address) ? address.map((a) => a.address) : [address]
              const stop = err ? undefined : all.map((a) => (typeof a === 'string' ? refusedHere(a) : undefined)).find(Boolean)
              if (stop) return callback(stop, address, family)
              callback(err, address, family)
            })
        }
      }
    }
    return (connect as (...a: unknown[]) => net.Socket).apply(this, args)
  } as typeof connect

  if (noLocal) {
    const udp = () => {
      refused?.({ power: 'udp' })
      throw refusal('use UDP')
    }
    for (const name of ['bind', 'connect', 'send'] as const) (dgram.Socket.prototype as unknown as Record<string, unknown>)[name] = udp
  }
}

/**
 * The schema child (`schema-entry.ts`) needs neither: `node:sqlite` opens nothing, and no socket connects or listens
 * (net, tls, http, fetch, unix sockets, named pipes, UDP). Drizzle Kit only works in memory.
 */
export function refuseDatabasesAndSockets(who: string) {
  const refuse = (what: string) =>
    function () {
      throw refusal(what, who)
    }
  const guarded = sqlite as unknown as Record<string, unknown>
  guarded.DatabaseSync = refuse('open a database')
  guarded.backup = refuse('open a database')
  net.Socket.prototype.connect = refuse('open a socket') as typeof net.Socket.prototype.connect
  net.Server.prototype.listen = refuse('listen on a socket') as typeof net.Server.prototype.listen
  for (const name of ['bind', 'connect', 'send'] as const) (dgram.Socket.prototype as unknown as Record<string, unknown>)[name] = refuse('use UDP')
  syncBuiltinESMExports()
}

const isRefused = (err: unknown) => {
  const code = (err as NodeJS.ErrnoException | null)?.code
  return code === 'ERR_ACCESS_DENIED' || code === 'ERR_DLOPEN_DISABLED'
}

/** The command a `child_process` function was asked to run, on one line: `git branch --format=…`. */
function commandOf(args: unknown[]): string {
  const [file, list] = args
  const words = [file, ...(Array.isArray(list) ? list : [])].filter((word) => typeof word === 'string')
  return words.join(' ').replace(/\s+/g, ' ').slice(0, 200)
}

/**
 * A preview's confinement tells what it refused, also when server.ts catches the error: the functions of the builtins it
 * refuses whole (commands, workers, the inspector) and `process.dlopen` report a refusal (`report`), then throw it to the
 * app as before. Other refusals reach main as the errors of the calls they failed (`refusalOf`: files, WASI).
 */
export function reportRefusals(report: (refusal: Refusal) => void) {
  const watch = (module: Record<string, unknown>, power: Refusal['power'], names: string[], detail?: (args: unknown[]) => string | undefined) => {
    for (const name of names) {
      const fn = module[name]
      if (typeof fn !== 'function') continue
      const said = (err: unknown, args: unknown[]) => {
        const about = detail?.(args)
        if (isRefused(err)) report({ power, ...(about && { detail: about }) })
        return err
      }
      module[name] = new Proxy(fn, {
        apply(target, self, args: unknown[]) {
          try {
            return Reflect.apply(target, self, args)
          } catch (err) {
            throw said(err, args)
          }
        },
        construct(target, args: unknown[], newTarget) {
          try {
            return Reflect.construct(target, args, newTarget) as object
          } catch (err) {
            throw said(err, args)
          }
        }
      })
    }
  }
  const builtin = (name: string) => process.getBuiltinModule(name) as Record<string, unknown>
  const everything = (module: Record<string, unknown>) => Object.keys(module)
  const commands = builtin('node:child_process')
  watch(commands, 'commands', everything(commands), commandOf)
  watch(builtin('node:worker_threads'), 'workers', ['Worker'])
  const inspector = builtin('node:inspector')
  watch(inspector, 'inspector', everything(inspector))
  watch(process as unknown as Record<string, unknown>, 'addons', ['dlopen'], ([, file]) => (typeof file === 'string' ? file : undefined))
  syncBuiltinESMExports()
}
