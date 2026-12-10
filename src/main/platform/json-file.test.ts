import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Fs from 'node:fs'

// renameSync and copyFileSync fail on demand: Windows refusing to replace an open file, a folder refusing a rename.
const refuse = vi.hoisted(() => ({ rename: 0, copy: 0 }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof Fs>()
  const failing = (name: 'rename' | 'copy', real: (...args: never[]) => unknown) =>
    (...args: never[]) => {
      if (refuse[name] > 0) {
        refuse[name]--
        throw Object.assign(new Error(`EPERM: operation not permitted, ${name}`), { code: 'EPERM' })
      }
      return real(...args)
    }
  return { ...fs, renameSync: failing('rename', fs.renameSync as never), copyFileSync: failing('copy', fs.copyFileSync as never) }
})

const { readJson, writeJsonAtomic, setCorruptListener, keepAside } = await import('./json-file')

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

let dir: string
let reported: { file: string; aside?: string }[]

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'renshi-json-'))
  reported = []
  setCorruptListener((problem) => reported.push({ file: problem.file, aside: problem.aside }))
  refuse.rename = 0
  refuse.copy = 0
})

afterEach(() => setCorruptListener(() => {}))

const asides = (name: string) => readdirSync(dir).filter((f) => f.startsWith(`${name}.corrupt-`))

describe('readJson', () => {
  it('gives the fallback for a missing file, and keeps nothing aside', () => {
    expect(readJson(join(dir, 'settings.json'), { fallback: { a: 1 }, guard: isObject })).toEqual({ a: 1 })
    expect(readdirSync(dir)).toEqual([])
    expect(reported).toEqual([])
  })

  it('reads a valid file', () => {
    writeFileSync(join(dir, 'settings.json'), '{"theme":"dark"}')
    expect(readJson(join(dir, 'settings.json'), { fallback: {}, guard: isObject })).toEqual({ theme: 'dark' })
  })

  it('keeps a file that will not parse aside, byte for byte, and a later write leaves the copy alone', () => {
    const file = join(dir, 'settings.json')
    writeFileSync(file, '{"theme": "dark",, oops')
    expect(readJson(file, { fallback: { fresh: true }, guard: isObject })).toEqual({ fresh: true })
    const [copy] = asides('settings.json')
    expect(copy).toMatch(/^settings\.json\.corrupt-\d+$/)
    expect(readFileSync(join(dir, copy!), 'utf8')).toBe('{"theme": "dark",, oops')
    expect(reported).toEqual([{ file, aside: join(dir, copy!) }])

    writeJsonAtomic(file, { theme: 'light' })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ theme: 'light' })
    expect(readFileSync(join(dir, copy!), 'utf8')).toBe('{"theme": "dark",, oops')
  })

  it('keeps valid JSON of the wrong shape aside', () => {
    const file = join(dir, 'projects.json')
    writeFileSync(file, '"just a string"')
    expect(readJson(file, { fallback: [], guard: Array.isArray })).toEqual([])
    expect(asides('projects.json')).toHaveLength(1)
  })

  it('still reads the file when a crash left a temp file beside it', () => {
    const file = join(dir, 'notes.json')
    writeFileSync(file, '{"doc":1}')
    writeFileSync(`${file}.12345.tmp`, '{"do')
    expect(readJson(file, { fallback: null, guard: isObject })).toEqual({ doc: 1 })
  })

  it('copies the file when the rename aside is refused', () => {
    const file = join(dir, 'secrets.json')
    writeFileSync(file, 'garbage')
    refuse.rename = 1
    expect(readJson(file, { fallback: {}, guard: isObject })).toEqual({})
    const [copy] = asides('secrets.json')
    expect(readFileSync(join(dir, copy!), 'utf8')).toBe('garbage')
  })

  it('keeps the newest three copies of a file', () => {
    const file = join(dir, 'settings.json')
    const now = vi.spyOn(Date, 'now')
    for (let i = 1; i <= 4; i++) {
      now.mockReturnValue(1_000 * i)
      writeFileSync(file, `bad ${i}`)
      readJson(file, { fallback: {}, guard: isObject })
    }
    now.mockRestore()
    expect(asides('settings.json').sort()).toEqual(['settings.json.corrupt-2000', 'settings.json.corrupt-3000', 'settings.json.corrupt-4000'])
    expect(readFileSync(join(dir, 'settings.json.corrupt-4000'), 'utf8')).toBe('bad 4')
  })

  it('for a cache, gives the fallback and keeps nothing aside', () => {
    const file = join(dir, 'favicons.json')
    writeFileSync(file, 'garbage')
    expect(readJson(file, { fallback: {}, guard: isObject, cache: true })).toEqual({})
    expect(asides('favicons.json')).toEqual([])
    expect(reported).toEqual([])
  })
})

describe('writeJsonAtomic', () => {
  it('creates the folder and writes the value', () => {
    const file = join(dir, 'a', 'b', 'chat.json')
    writeJsonAtomic(file, { items: [] })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ items: [] })
    expect(readdirSync(join(dir, 'a', 'b'))).toEqual(['chat.json'])
  })

  it('on Windows, writes in place when the rename is refused, and removes its temp file', () => {
    const file = join(dir, 'chat.json')
    writeFileSync(file, '{"old":true}')
    refuse.rename = 1
    writeJsonAtomic(file, { new: true }, { windows: true })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ new: true })
    expect(readdirSync(dir)).toEqual(['chat.json'])
  })

  it('elsewhere, throws when the rename is refused and leaves the old file', () => {
    const file = join(dir, 'chat.json')
    writeFileSync(file, '{"old":true}')
    refuse.rename = 1
    expect(() => writeJsonAtomic(file, { new: true }, { windows: false })).toThrow(/EPERM/)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ old: true })
  })

  it.skipIf(process.platform === 'win32')('gives the file its mode on every save, not only the first', () => {
    const file = join(dir, 'agent-secrets.json')
    writeFileSync(file, '{}')
    chmodSync(file, 0o644)
    writeJsonAtomic(file, { key: 'x' }, { mode: 0o600 })
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})

describe('keepAside', () => {
  it('does nothing for a missing file', () => {
    expect(keepAside(join(dir, 'missing.json'), new Error('x'))).toBeUndefined()
    expect(existsSync(join(dir, 'missing.json'))).toBe(false)
    expect(reported).toEqual([])
  })
})
