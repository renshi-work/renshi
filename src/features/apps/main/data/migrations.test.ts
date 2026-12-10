import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer, type AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type * as Compile from '../build/compile'

// schema.ts's bundle, counted: a migration asked again for the same files bundles nothing. `code`: what it bundles to.
const schema = vi.hoisted(() => ({ bundles: 0, code: undefined as string | undefined, entry: '' }))
vi.mock('../build/compile', async (actual) => ({
  ...(await actual<typeof Compile>()),
  bundleSchema: async () => {
    schema.bundles++
    return schema.code
  }
}))
vi.mock('../electron', () => ({ schemaHostEntry: () => schema.entry }))

const { appDb, closeAppDb } = await import('./data')
const { migrateApp, nextMigration, tryMigrations } = await import('./migrations')

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

/** An app's folder with these migrations (`drizzle/<name>/migration.sql`). */
function app(migrations: Record<string, string>) {
  const dir = temp('renshi-app-')
  for (const [name, sql] of Object.entries(migrations)) {
    mkdirSync(join(dir, 'drizzle', name), { recursive: true })
    writeFileSync(join(dir, 'drizzle', name, 'migration.sql'), sql)
  }
  return dir
}

const INIT = { '20260101000000_init': 'CREATE TABLE notes (id integer PRIMARY KEY, body text NOT NULL);' }

describe("an app's migrations", () => {
  it('run on a new database, once', () => {
    const data = temp('renshi-data-')
    const dir = app(INIT)
    expect(migrateApp(dir, data, false)).toBe(true)
    appDb(data).run('INSERT INTO notes (body) VALUES (?)', ['first'])
    expect(migrateApp(dir, data, false)).toBe(false)
    expect(appDb(data).query('SELECT body FROM notes')).toEqual([{ body: 'first' }])
    closeAppDb(data)
  })

  it("bring a database up to the app's new version, keeping what was saved and a backup of it", () => {
    const data = temp('renshi-data-')
    migrateApp(app(INIT), data, false)
    appDb(data).run('INSERT INTO notes (body) VALUES (?)', ['kept'])
    const next = app({ ...INIT, '20260102000000_tags': 'ALTER TABLE notes ADD tag text;' })
    expect(tryMigrations(next, data)).toBeUndefined()
    expect(migrateApp(next, data, true)).toBe(true)
    expect(appDb(data).query('SELECT body, tag FROM notes')).toEqual([{ body: 'kept', tag: null }])
    closeAppDb(data)
  })

  it('leave the data as it was when one fails, and say which', () => {
    const data = temp('renshi-data-')
    migrateApp(app(INIT), data, false)
    appDb(data).run('INSERT INTO notes (body) VALUES (?)', ['safe'])
    const broken = app({ ...INIT, '20260102000000_broken': 'ALTER TABLE notes ADD tag text;\n--> statement-breakpoint\nALTER TABLE missing ADD x text;' })
    expect(tryMigrations(broken, data)).toMatch(/20260102000000_broken.*no such table: missing/)
    expect(() => migrateApp(broken, data, true)).toThrow(/no such table: missing/)
    expect(appDb(data).query("SELECT name FROM pragma_table_info('notes')").map((r) => (r as { name: string }).name)).toEqual(['id', 'body'])
    expect(appDb(data).query('SELECT body FROM notes')).toEqual([{ body: 'safe' }])
    closeAppDb(data)
  })
})

// `setAuthorizer` came with Node 24 (Electron's); Node 22 has none, so there the guard cannot run (data.test.ts).
const hasAuthorizer = typeof (DatabaseSync.prototype as { setAuthorizer?: unknown }).setAuthorizer === 'function'

describe.skipIf(!hasAuthorizer)("an app's migration SQL stays in its own database", () => {
  const attaching = (to: string) => ({ ...INIT, '20260102000000_reach': `ATTACH DATABASE '${to}' AS other;\n--> statement-breakpoint\nCREATE TABLE other.taken (x integer);` })

  it('may not attach another file, nor create one, when tried', () => {
    const data = temp('renshi-data-')
    migrateApp(app(INIT), data, false)
    const out = join(temp('renshi-elsewhere-'), 'made.sqlite')
    expect(tryMigrations(app(attaching(out)), data)).toMatch(/not authorized|authorization denied/)
    expect(existsSync(out)).toBe(false)
    closeAppDb(data)
  })

  it('may not attach another file when run, the data left as it was', () => {
    const data = temp('renshi-data-')
    migrateApp(app(INIT), data, false)
    appDb(data).run('INSERT INTO notes (body) VALUES (?)', ['safe'])
    const out = join(temp('renshi-elsewhere-'), 'made.sqlite')
    expect(() => migrateApp(app(attaching(out)), data, true)).toThrow(/not authorized|authorization denied/)
    expect(existsSync(out)).toBe(false)
    expect(appDb(data).query('SELECT body FROM notes')).toEqual([{ body: 'safe' }])
    closeAppDb(data)
  })
})

describe('the migration schema.ts needs', () => {
  it('is worked out once while the files stay the same, again once schema.ts changes', async () => {
    const dir = app(INIT)
    writeFileSync(join(dir, 'schema.ts'), 'export const a = 1\n')
    await nextMigration(dir)
    await nextMigration(dir)
    expect(schema.bundles).toBe(1)
    writeFileSync(join(dir, 'schema.ts'), 'export const a = 2\n')
    const later = new Date(Date.now() + 5_000)
    utimesSync(join(dir, 'schema.ts'), later, later)
    await nextMigration(dir)
    expect(schema.bundles).toBe(2)
  })
})

/** The schema child runs on the test's Node, which must be 24 and the parent's own binary (process.test.ts says why). */
const NODE = Number(process.versions.node.split('.')[0]) >= 24

/** An .asar archive (Electron's own default app), when the tests run on Electron's Node: it reads into any of them. */
function electronAsar(): string | undefined {
  if (!process.versions.electron) return undefined
  const bin = dirname(process.execPath)
  return [join(bin, '..', 'Resources', 'default_app.asar'), join(bin, 'resources', 'default_app.asar')].find((file) => existsSync(file))
}

describe.skipIf(!NODE)("Drizzle Kit on an app's schema.ts, in a confined child of its own", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    const { bundleServerHost } = await import('../server/host-bundle')
    schema.entry = join(temp('renshi-schema-host-'), 'app-schema-host.cjs')
    writeFileSync(schema.entry, (await bundleServerHost(join(import.meta.dirname, '../server/schema-entry.ts'))).code)
  })
  afterAll(() => (schema.code = undefined))

  const table = (column: string) => String.raw`
const { sqliteTable, integer, text } = require('drizzle-orm/sqlite-core')
exports.notes = sqliteTable('notes', { id: integer('id').primaryKey(), ${column}: text('${column}') })
`
  /** An app folder of its own (the migrations are remembered per folder and files). */
  const fresh = (code: string) => {
    schema.code = code
    const dir = app({})
    writeFileSync(join(dir, 'schema.ts'), code)
    return dir
  }

  it('writes the first migration, then asks whether a column is new or renamed, and does as told', async () => {
    const dir = fresh(table('body'))
    const first = await nextMigration(dir)
    expect(first?.sql).toContain('CREATE TABLE `notes`')
    first!.write()
    schema.code = table('text')
    writeFileSync(join(dir, 'schema.ts'), schema.code)
    const later = new Date(Date.now() + 5_000)
    utimesSync(join(dir, 'schema.ts'), later, later)
    await expect(nextMigration(dir)).rejects.toThrow('schema.ts: is "notes.text" new, or an old one renamed?')
    expect((await nextMigration(dir, { 'notes.text': 'notes.body' }))?.sql).toContain('RENAME COLUMN `body` TO `text`')
    expect((await nextMigration(dir, { 'notes.text': null }))?.deletes).toEqual(['notes.body'])
  })

  it('runs outside main, and may only import Drizzle', async () => {
    await expect(nextMigration(fresh('throw new Error("ran in " + process.pid)'))).rejects.toThrow(/^schema\.ts: ran in \d+$/)
    await expect(nextMigration(fresh('throw new Error("ran in " + process.pid)'))).rejects.not.toThrow(`ran in ${process.pid}`)
    await expect(nextMigration(fresh("require('node:fs')"))).rejects.toThrow('schema.ts may only import drizzle-orm and drizzle-orm/sqlite-core, not "node:fs".')
  })

  it('reads no file, runs no command', async () => {
    const reads = "process.getBuiltinModule('node:fs').readdirSync(process.getBuiltinModule('node:os').homedir())"
    await expect(nextMigration(fresh(reads))).rejects.toThrow(/ERR_ACCESS_DENIED|Access to this API has been restricted/)
    const runs = "process.getBuiltinModule('node:child_process').execFileSync('echo', ['hi'])"
    await expect(nextMigration(fresh(runs))).rejects.toThrow(/ERR_ACCESS_DENIED|Access to this API has been restricted/)
  })

  it('opens no database and no socket (node:sqlite and sockets pass by Node\'s permission model)', async () => {
    const box = temp('renshi-schema-reach-')
    const db = join(box, 'other.sqlite')
    const builtin = (name: string, use: string) => `const m = process.getBuiltinModule('node:${name}'); ${use}`
    // A socket on this computer that counts who reached it (docker.sock's kind), and a TCP port.
    let reached = 0
    const counting = () => createServer((s) => (reached++, s.on('error', () => {}).end()))
    const sock = join(box, 's.sock')
    const unix = counting()
    const tcp = counting()
    await new Promise<void>((resolve) => unix.listen(sock, resolve))
    await new Promise<void>((resolve) => tcp.listen(0, '127.0.0.1', resolve))
    const port = (tcp.address() as AddressInfo).port
    try {
      const tries = {
        database: builtin('sqlite', `new m.DatabaseSync(${JSON.stringify(db)}).exec('create table t(a)')`),
        memory: builtin('sqlite', "new m.DatabaseSync(':memory:')"),
        unix: builtin('net', `m.connect(${JSON.stringify(sock)})`),
        tcp: builtin('net', `m.connect(${port}, '127.0.0.1')`),
        tls: builtin('tls', `m.connect(${port}, '127.0.0.1')`),
        http: builtin('http', `m.get('http://127.0.0.1:${port}/')`),
        server: builtin('net', 'm.createServer().listen(0)'),
        udp: builtin('dgram', "m.createSocket('udp4').send('x', 9, '127.0.0.1')")
      }
      for (const [name, code] of Object.entries(tries)) {
        const said = await nextMigration(fresh(`${code}\nthrow new Error('went through')`)).then(String, (err: Error) => err.message)
        expect([name, said]).toEqual([name, expect.stringMatching(/^schema\.ts: Renshi does not let an app's schema\.ts /)])
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(reached).toBe(0)
      expect(existsSync(db)).toBe(false)
    } finally {
      unix.close()
      tcp.close()
    }
  })

  it.skipIf(!electronAsar())("reads nothing inside an .asar archive (Electron's Node reads them past the permission model)", async () => {
    const asar = JSON.stringify(electronAsar())
    const tries = {
      fs: `process.getBuiltinModule('node:fs').readFileSync(${asar} + '/package.json', 'utf8')`,
      turnedOn: `process.noAsar = false; process.getBuiltinModule('node:fs').readFileSync(${asar} + '/package.json', 'utf8')`,
      binding: `new (process._linkedBinding('electron_common_asar').Archive)(${asar}).getFileInfo('package.json')`
    }
    for (const [name, code] of Object.entries(tries)) {
      const said = await nextMigration(fresh(`${code}\nthrow new Error('went through')`)).then(String, (err: Error) => err.message)
      expect([name, said]).toEqual([name, expect.stringMatching(/ERR_ACCESS_DENIED|Access to this API has been restricted|_linkedBinding is not a function/)])
    }
  })

  it('says what Drizzle Kit printed when it refuses a schema and exits', async () => {
    const twice = String.raw`
const { sqliteTable, integer } = require('drizzle-orm/sqlite-core')
exports.a = sqliteTable('notes', { id: integer('id').primaryKey() })
exports.b = sqliteTable('notes', { id: integer('id').primaryKey() })
`
    await expect(nextMigration(fresh(twice))).rejects.toThrow("schema.ts: 'notes' table name is a duplicate")
  })
})
