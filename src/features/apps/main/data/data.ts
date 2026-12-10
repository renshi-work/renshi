import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { AppSqlRequest, AppSqlResult } from '../../shared'

/**
 * Each installation's own SQLite database (`node:sqlite`, Electron's Node): what the app keeps that
 * no service holds (a project picked for a ticket, notes, a triage state). `data.sqlite` in the
 * installation's data folder (`<userData>/app-data/<installation id>/`); an app being built in a
 * session has its own folder for its preview (index.ts `appDataDir`).
 */

export interface AppDb {
  /** The connection itself, for Drizzle (`sqlite` of @renshi/server). */
  client: DatabaseSync
  query<T = Record<string, unknown>>(sql: string, params?: AppSqlRequest['params']): T[]
  run(sql: string, params?: AppSqlRequest['params']): { changes: number; lastInsertRowid: number }
  exec(sql: string): void
  close(): void
}

const open = new Map<string, AppDb>()

/** Integers past 2^53 come back as bigint: numbers where they fit, so they cross IPC and JSON. */
function plain(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) out[k] = typeof v === 'bigint' && Number.isSafeInteger(Number(v)) ? Number(v) : v
  return out
}

function bind(params: AppSqlRequest['params']): SQLInputValue[] {
  if (params === undefined) return []
  const value = (v: unknown): SQLInputValue =>
    v === undefined ? null : typeof v === 'boolean' ? Number(v) : v !== null && typeof v === 'object' && !(v instanceof Uint8Array) ? JSON.stringify(v) : (v as SQLInputValue)
  if (Array.isArray(params)) return params.map(value)
  return [Object.fromEntries(Object.entries(params).map(([k, v]) => [k, value(v)])) as unknown as SQLInputValue]
}

export const DB_FILE = 'data.sqlite'

// SQLite's authorizer codes (node:sqlite `constants`, Node 24): attaching is how SQL reaches another file, and
// `VACUUM INTO` attaches the file it writes.
const SQLITE_OK = 0
const SQLITE_DENY = 1
const SQLITE_ATTACH = 24
const SQLITE_DETACH = 25

/** The connections running Renshi's own SQL right now (`asRenshi`): only those may attach. */
const trusted = new WeakSet<DatabaseSync>()

/**
 * App and agent SQL (`apps:sql`, `app_sql`, an app's `migration.sql`) may not attach another database (another
 * installation's data) nor write one anywhere (`VACUUM INTO`): every connection that runs it gets this. A text filter
 * would lose to comments; the authorizer sees the statement as SQLite compiled it. Node 22 has no `setAuthorizer`:
 * there the guard is off. `load_extension` is already refused by node:sqlite (`allowExtension` is false).
 */
export function noAttach(db: DatabaseSync) {
  const withAuthorizer = db as DatabaseSync & { setAuthorizer?: (fn: ((action: number) => number) | null) => void }
  withAuthorizer.setAuthorizer?.((action) => ((action === SQLITE_ATTACH || action === SQLITE_DETACH) && !trusted.has(db) ? SQLITE_DENY : SQLITE_OK))
}

/** Runs Renshi's own SQL that attaches (its `VACUUM INTO` copy) on an app's connection. Synchronous only. */
export function asRenshi<T>(db: AppDb, fn: () => T): T {
  trusted.add(db.client)
  try {
    return fn()
  } finally {
    trusted.delete(db.client)
  }
}

export function appDb(dataDir: string): AppDb {
  const found = open.get(dataDir)
  if (found) return found
  mkdirSync(dataDir, { recursive: true })
  // The app's server host writes it too, from its own process: wait for its write to end rather than fail.
  const db = new DatabaseSync(join(dataDir, DB_FILE), { timeout: 5000 })
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  noAttach(db)
  const view = dbView(db)
  open.set(dataDir, view)
  changes.set(dataDir, changeMark(view))
  return view
}

/** `db` of `@renshi/server` on a connection: in main here, in an app's server host there (`server/host-entry.ts`). */
export function dbView(db: DatabaseSync): AppDb {
  return {
    client: db,
    query: <T>(sql: string, params?: AppSqlRequest['params']) =>
      (db.prepare(sql).all(...bind(params)) as Record<string, unknown>[]).map(plain) as T[],
    run: (sql, params) => {
      const r = db.prepare(sql).run(...bind(params))
      return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }
    },
    exec: (sql) => db.exec(sql),
    close: () => db.close()
  }
}

/** Closes a database before its folder goes (an uninstall). */
export function closeAppDb(dataDir: string) {
  const db = open.get(dataDir)
  if (!db) return
  open.delete(dataDir)
  changes.delete(dataDir)
  db.close()
}

const changes = new Map<string, string>()

/**
 * Where a database stands, seen from main's connection: its own writes (`total_changes`) and those another connection
 * committed (`data_version`: the app's server host, a process of its own).
 */
const changeMark = (db: AppDb) =>
  `${db.query<{ n: number }>('SELECT total_changes() AS n')[0].n}:${db.query<{ data_version: number }>('PRAGMA data_version')[0].data_version}`

/**
 * Whether an app's database changed since the last call: the app's pages read again (`useData`, `useSql`). A database
 * main has not opened yet was written by the server host alone (the file is there): it changed.
 */
export function dataChanged(dataDir: string): boolean {
  const found = open.get(dataDir)
  if (!found && !existsSync(join(dataDir, DB_FILE))) return false
  const db = found ?? appDb(dataDir)
  const mark = changeMark(db)
  const before = changes.get(dataDir)
  changes.set(dataDir, mark)
  return !found || mark !== before
}

export function runSql(db: AppDb, req: AppSqlRequest): AppSqlResult {
  if (req.op === 'query') return db.query(req.sql, req.params)
  if (req.op === 'run') return db.run(req.sql, req.params)
  db.exec(req.sql)
  return null
}
