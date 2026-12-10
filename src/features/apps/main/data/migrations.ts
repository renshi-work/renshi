import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Hint, MissingHint } from 'drizzle-kit/payload/sqlite'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { remember } from '../build/cache'
import { buildKey, bundleSchema } from '../build/compile'
import { appDb, asRenshi, closeAppDb, DB_FILE, noAttach } from './data'
import { schemaHostEntry } from '../electron'
import { runSchema } from '../server/process'
import { errorMessage } from '../../../../shared/core/errors'

/**
 * An app's own tables, with Drizzle: schema.ts declares them, `drizzle/` holds the migrations Drizzle
 * Kit writes from it (one folder each: migration.sql, snapshot.json), and each database records the
 * ones it ran (`__drizzle_migrations`). Renshi writes them while the agent builds the app (`check_app`,
 * `nextMigration`) and runs those a database lacks before the app opens (`migrateApp`), however the
 * new version came.
 *
 * They always run on a copy that then replaces the database: a failure leaves the data as it was, and
 * foreign keys can be off while Drizzle rebuilds a table (SQLite ignores that switch inside a
 * transaction, and dropping the old table would delete the rows that point at it).
 */

const FOLDER = 'drizzle'
const TABLE = '__drizzle_migrations'
/** Databases kept from before a migration, the newest ones. */
const BACKUPS = 5

const folderOf = (dir: string) => join(dir, FOLDER)

const migrationsOf = (dir: string) => (existsSync(folderOf(dir)) ? readMigrationFiles({ migrationsFolder: folderOf(dir) }) : [])

/** The migrations a database ran. */
function appliedIn(db: DatabaseSync): { name: string; hash: string }[] {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(TABLE)) return []
  return db.prepare(`SELECT name, hash FROM ${TABLE} ORDER BY id`).all() as { name: string; hash: string }[]
}

/** Whether a database lacks some of the app's migrations: `migrateApp` would replace it. */
export function isPending(dir: string, dataDir: string): boolean {
  const all = migrationsOf(dir)
  if (!all.length) return false
  if (!existsSync(join(dataDir, DB_FILE))) return true
  const applied = new Set(appliedIn(appDb(dataDir).client).map((m) => m.name))
  return all.some((m) => !applied.has(m.name))
}

/** A consistent copy of an app's database as one file, nothing when it has none yet. */
export function copyDatabase(dataDir: string, to: string) {
  rmSync(to, { force: true })
  if (!existsSync(join(dataDir, DB_FILE))) return
  const db = appDb(dataDir)
  asRenshi(db, () => db.client.prepare('VACUUM INTO ?').run(to))
}

/** Runs on a database file nothing else has open the migrations it lacks, all or none. */
function runMigrations(dir: string, file: string) {
  const client = new DatabaseSync(file)
  // The app's migration.sql, which the agent edits: it may not reach another file.
  noAttach(client)
  try {
    client.exec('PRAGMA foreign_keys = OFF')
    migrate(drizzle({ client }), { migrationsFolder: folderOf(dir) })
    const broken = client.prepare('PRAGMA foreign_key_check').all() as { table: string; parent: string }[]
    if (broken.length) throw new Error(`Rows of ${broken[0].table} point at rows of ${broken[0].parent} that are gone.`)
  } catch (err) {
    const { query, cause } = err as { query?: string; cause?: unknown }
    if (!(cause instanceof Error)) throw err
    const name = query && migrationsOf(dir).find((m) => m.sql.some((s) => s.trim() === query.trim()))?.name
    throw new Error(`${name ? `${FOLDER}/${name}: ` : ''}${cause.message}${query ? ` (${query.trim().slice(0, 300)})` : ''}`, { cause: err })
  } finally {
    client.close()
  }
}

export function keepBackup(dataDir: string, file: string) {
  const backups = join(dataDir, 'backups')
  mkdirSync(backups, { recursive: true })
  const backup = join(backups, `${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`)
  try {
    // The file itself under a second name: no copy to run out of disk for.
    linkSync(file, backup)
  } catch {
    cpSync(file, backup)
  }
  for (const old of readdirSync(backups).sort().slice(0, -BACKUPS)) rmSync(join(backups, old), { force: true })
}

export interface PreparedMigration {
  /** The migrated copy becomes the database, which is closed and opened again. `backup` keeps it as it was in `backups/`. */
  commit(backup: boolean): void
  discard(): void
}

/**
 * The migrations an app's database lacks, run on a copy next to it; undefined when it lacks none. Throws when one fails.
 * Whatever is written to the database before `commit` is lost: commit in the same tick.
 */
export function prepareMigration(dir: string, dataDir: string): PreparedMigration | undefined {
  if (!isPending(dir, dataDir)) return undefined
  mkdirSync(dataDir, { recursive: true })
  const next = join(dataDir, `next-${DB_FILE}`)
  const discard = () => rmSync(next, { force: true })
  try {
    copyDatabase(dataDir, next)
    runMigrations(dir, next)
  } catch (err) {
    discard()
    throw err
  }
  return {
    discard,
    commit: (backup) => {
      const file = join(dataDir, DB_FILE)
      // Closing folds the write-ahead log into the file.
      closeAppDb(dataDir)
      if (backup && existsSync(file)) keepBackup(dataDir, file)
      // What is left of the old log must not meet the new file.
      for (const suffix of ['-wal', '-shm']) rmSync(`${file}${suffix}`, { force: true })
      renameSync(next, file)
    }
  }
}

/** Brings an app's database up to the migrations in its folder. True when it ran some; throws when one fails, the data untouched. */
export function migrateApp(dir: string, dataDir: string, backup: boolean): boolean {
  const next = prepareMigration(dir, dataDir)
  next?.commit(backup)
  return !!next
}

/**
 * A migration people's data already went through that a new version drops, or makes end in other tables; undefined when
 * there is none. Its SQL may change: that is how one that fails on somebody's data is corrected.
 */
export function changedMigration(before: Map<string, Buffer>, after: Map<string, Buffer>): string | undefined {
  return [...before].find(([path, content]) => path.startsWith(`${FOLDER}/`) && path.endsWith('snapshot.json') && !after.get(path)?.equals(content))?.[0]
}

/**
 * Why an app's migrations would not work on this data, tried on a copy; undefined when they do. `ran` is the version
 * the data is on.
 */
export function tryMigrations(dir: string, dataDir: string, ran?: string): string | undefined {
  if (!migrationsOf(dir).length && !existsSync(join(dataDir, DB_FILE))) return undefined
  const temp = mkdtempSync(join(tmpdir(), 'renshi-app-'))
  const file = join(temp, DB_FILE)
  try {
    copyDatabase(dataDir, file)
    if (existsSync(file)) {
      const db = new DatabaseSync(file)
      noAttach(db)
      const applied = appliedIn(db)
      db.close()
      const local = new Map(migrationsOf(dir).map((m) => [m.name, m.hash]))
      const snapshot = (from: string, name: string) => readFileSync(join(folderOf(from), name, 'snapshot.json'))
      const sameTables = (name: string) => !!ran && existsSync(join(folderOf(ran), name, 'snapshot.json')) && snapshot(ran, name).equals(snapshot(dir, name))
      const changed = applied.find((m) => local.get(m.name) !== m.hash && !(local.has(m.name) && sameTables(m.name)))
      if (changed) return `${FOLDER}/${changed.name} already ran on this data and was ${local.has(changed.name) ? 'changed' : 'removed'} since: put it back as it was, then change schema.ts for a new migration.`
    }
    if (migrationsOf(dir).length) runMigrations(dir, file)
    return undefined
  } catch (err) {
    return errorMessage(err)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

/** Trials kept while the app's files and the database stay the same: the install button asks on each change to the artifact. */
const trials = new Map<string, Promise<string | undefined>>()

/** `tryMigrations`, once per version of the files and of the database (its file and log, by size and time). */
export function triedMigrations(dir: string, dataDir: string, ran?: string): Promise<string | undefined> {
  const db = join(dataDir, DB_FILE)
  const stamp = (file: string) => {
    const found = statSync(file, { throwIfNoEntry: false })
    return found ? `${found.size}:${found.mtimeMs}` : '-'
  }
  const app = buildKey(dir)
  const installed = ran ? buildKey(ran) : ''
  if (!app || installed === undefined) return Promise.resolve(tryMigrations(dir, dataDir, ran))
  const key = [app, dataDir, stamp(db), stamp(`${db}-wal`), installed].join('\0')
  return remember(trials, key, async () => tryMigrations(dir, dataDir, ran), undefined, 64)
}

// ---- writing migrations from schema.ts -----------------------------------------------------------

export interface NextMigration {
  /** The statements that bring the last migration's tables to schema.ts. */
  sql: string
  /** The tables ("notes") and columns ("notes.body") it deletes with what people saved in them. */
  deletes: string[]
  /** Writes it to `drizzle/`; returns its folder's path in the app. */
  write(): string
}

interface Snapshot {
  id: string
  ddl: { entityType: string; table?: string; name: string }[]
  /** "old->new", what Renshi was told when it wrote the migration. */
  renames?: string[]
}

const readSnapshot = (dir: string, migration: string) => JSON.parse(readFileSync(join(folderOf(dir), migration, 'snapshot.json'), 'utf8')) as Snapshot

/** "notes" for each table, "notes.body" for each column. */
const namesOf = (snapshot: Snapshot | undefined) =>
  new Set(snapshot?.ddl.flatMap((e) => (e.entityType === 'tables' ? [e.name] : e.entityType === 'columns' ? [`${e.table}.${e.name}`] : [])))

/** What a name was called before some renames (its table's count for a column). */
function nameBefore(name: string, renames: string[]): string {
  const pairs = renames.map((r) => r.split('->'))
  const own = pairs.find(([, to]) => to === name)?.[0]
  if (own) return own
  const [table, column] = name.split('.')
  const oldTable = column && pairs.find(([, to]) => to === table)?.[0]
  return oldTable ? `${oldTable}.${column}` : name
}

function deletedNames(before: Set<string>, after: Set<string>, renames: string[]): string[] {
  const kept = new Set([...after].map((name) => nameBefore(name, renames)))
  const gone = [...before].filter((name) => !kept.has(name))
  // A deleted table says it for its columns.
  return gone.filter((name) => !name.includes('.') || !gone.includes(name.split('.')[0]))
}

export const migrationNames = (dir: string) => migrationsOf(dir).map((m) => m.name)

/** Of the names a new migration of `dir` deletes, those people have data in: `released` are the migrations they ran or are offered. */
export function releasedNames(names: string[], dir: string, released: string[]): string[] {
  const ran = migrationNames(dir).filter((name) => released.includes(name)).at(-1)
  if (!ran) return []
  const known = namesOf(readSnapshot(dir, ran))
  const since = migrationsOf(dir)
    .filter((m) => m.name > ran)
    .reverse()
  return names.filter((name) => known.has(since.reduce((n, m) => nameBefore(n, readSnapshot(dir, m.name).renames ?? []), name)))
}

/** What was renamed, new name to old one: `{ "notes.body": "notes.text" }`; null = not renamed, new. */
export type Renames = Record<string, string | null>

const label = (entity: readonly string[]) => entity.slice(1).join('.')
const entityOf = (name: string) => ['public', ...name.split('.')] as [string, string, string]

function hintsOf(renames: Renames): Hint[] {
  return Object.entries(renames).map(([to, from]) => {
    const kind = to.includes('.') ? 'column' : 'table'
    return from === null ? ({ type: 'create', kind, entity: entityOf(to) } as Hint) : ({ type: 'rename', kind, from: entityOf(from), to: entityOf(to) } as Hint)
  })
}

function question(missing: readonly MissingHint[]): string {
  const names = missing.map((m) => `"${label(m.entity)}"`).join(', ')
  return `schema.ts: is ${names} new, or an old one renamed? Check again with \`renamed\`: the old name ({ "notes.body": "notes.text" }) keeps its data, null ({ "notes.body": null }) makes it new and deletes the old one with its data. When it is not clear from what the user asked, ask them: keep what people already entered under the new name, or start empty.`
}

/** The migrations schema.ts needs, kept while the app's files (schema.ts, what it imports, `drizzle/`) stay the same. */
const nexts = new Map<string, Promise<NextMigration | undefined>>()

/** The migration schema.ts still needs; undefined when its tables are as the last one left them (or there is no schema.ts). */
export function nextMigration(dir: string, renames: Renames = {}): Promise<NextMigration | undefined> {
  const key = buildKey(dir)
  // Writing it changes `drizzle/`, so the next call asks again.
  return key ? remember(nexts, `${key}\0${JSON.stringify(renames)}`, () => writtenFrom(dir, renames)) : writtenFrom(dir, renames)
}

async function writtenFrom(dir: string, renames: Renames): Promise<NextMigration | undefined> {
  const code = await bundleSchema(dir)
  if (code === undefined) return undefined
  const last = migrationsOf(dir).at(-1)?.name
  const previous = last ? readSnapshot(dir, last) : undefined
  const result = await runSchema({ entry: schemaHostEntry(), input: { code, previous, hints: hintsOf(renames) } })
  if ('error' in result) throw new Error(`schema.ts: ${result.error}`)
  if ('missing' in result) throw new Error(question(result.missing))
  if (!result.statements.length) return undefined
  const sql = result.statements.join('\n--> statement-breakpoint\n')
  const snapshot = result.snapshot as Snapshot
  const renamed = Object.entries(renames).flatMap(([to, from]) => (from === null ? [] : [`${from}->${to}`]))
  return {
    sql,
    deletes: deletedNames(namesOf(previous), namesOf(snapshot), renamed),
    write: () => {
      // Migrations run in the order of their names, which start with the second they were written.
      const stamp = (ms: number) => new Date(ms).toISOString().replace(/\D/g, '').slice(0, 14)
      let at = Date.now()
      while (last && stamp(at) <= last.slice(0, 14)) at += 1000
      const name = `${stamp(at)}_${last ? 'update' : 'init'}`
      mkdirSync(join(folderOf(dir), name), { recursive: true })
      writeFileSync(join(folderOf(dir), name, 'migration.sql'), sql)
      writeFileSync(join(folderOf(dir), name, 'snapshot.json'), JSON.stringify({ ...snapshot, renames: renamed }, null, 2))
      return `${FOLDER}/${name}`
    }
  }
}
