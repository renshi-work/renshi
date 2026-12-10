import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appDb, asRenshi, closeAppDb, dataChanged, runSql } from './data'

// `setAuthorizer` came with Node 24 (Electron 45's); Node 22 has none, so there the guard cannot run.
const hasAuthorizer = typeof (DatabaseSync.prototype as { setAuthorizer?: unknown }).setAuthorizer === 'function'

describe.skipIf(!hasAuthorizer)('app SQL stays in its own database', () => {
  let root: string
  let a: string
  let b: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renshi-data-'))
    a = join(root, 'a')
    b = join(root, 'b')
    appDb(b).exec("CREATE TABLE secrets (v TEXT); INSERT INTO secrets VALUES ('theirs')")
    closeAppDb(b)
  })

  afterEach(() => {
    closeAppDb(a)
    rmSync(root, { recursive: true, force: true })
  })

  it('refuses to attach another database', () => {
    expect(() => runSql(appDb(a), { op: 'exec', sql: `ATTACH DATABASE '${join(b, 'data.sqlite')}' AS o` })).toThrow(/not authorized|authorization denied/)
  })

  it('refuses VACUUM INTO, however it is written, and writes no file', () => {
    const out = join(root, 'copy.sqlite')
    expect(() => runSql(appDb(a), { op: 'exec', sql: `VACUUM/**/INTO '${out}'` })).toThrow(/not authorized|authorization denied/)
    expect(existsSync(out)).toBe(false)
  })

  it('lets ordinary SQL and pragmas through', () => {
    const db = appDb(a)
    runSql(db, { op: 'exec', sql: 'CREATE TABLE t (x INTEGER)' })
    runSql(db, { op: 'run', sql: 'INSERT INTO t VALUES (?)', params: [1] })
    expect(runSql(db, { op: 'query', sql: 'SELECT x FROM t' })).toEqual([{ x: 1 }])
    expect(runSql(db, { op: 'query', sql: 'PRAGMA journal_mode' })).toEqual([{ journal_mode: 'wal' }])
  })

  it("lets Renshi's own copy through", () => {
    const out = join(root, 'copy.sqlite')
    const db = appDb(a)
    db.exec('CREATE TABLE t (x INTEGER)')
    asRenshi(db, () => db.client.prepare('VACUUM INTO ?').run(out))
    expect(existsSync(out)).toBe(true)
    // and the guard is back afterwards
    expect(() => db.exec(`VACUUM INTO '${join(root, 'again.sqlite')}'`)).toThrow(/not authorized|authorization denied/)
  })
})

describe("an app's pages hear of every change to its database", () => {
  let data: string

  beforeEach(() => {
    data = mkdtempSync(join(tmpdir(), 'renshi-data-'))
  })

  afterEach(() => {
    closeAppDb(data)
    rmSync(data, { recursive: true, force: true })
  })

  /** Another process's connection, as the app's server host has. */
  const other = () => new DatabaseSync(join(data, 'data.sqlite'), { timeout: 5000 })

  it("sees main's own writes and those another connection commits", () => {
    const db = appDb(data)
    expect(dataChanged(data)).toBe(false)
    db.exec('CREATE TABLE t (x INTEGER); INSERT INTO t VALUES (1)')
    expect(dataChanged(data)).toBe(true)
    expect(dataChanged(data)).toBe(false)
    const host = other()
    host.exec('INSERT INTO t VALUES (2)')
    host.close()
    expect(dataChanged(data)).toBe(true)
    expect(dataChanged(data)).toBe(false)
  })

  it('sees a database only the other process opened, and makes none', () => {
    expect(dataChanged(data)).toBe(false)
    expect(existsSync(join(data, 'data.sqlite'))).toBe(false)
    const host = other()
    host.exec('CREATE TABLE t (x INTEGER)')
    host.close()
    expect(dataChanged(data)).toBe(true)
    expect(dataChanged(data)).toBe(false)
  })
})
