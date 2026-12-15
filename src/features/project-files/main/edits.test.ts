import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FILES_FOLDER, LEGACY_FILES_FOLDER } from '../../../shared/core/legacy-names'
import { MAX_FILE } from '../../files/main'
import * as disk from './disk'
import { ProjectFileEdits } from './edits'

/** Reading and saving project files on a real temporary folder: what is kept, refused, and every race a save can lose. */

// The two looks at the disk a save takes: a test writes right after one of them, as another program would.
vi.mock('./disk', async (original) => {
  const real = await original<typeof disk>()
  return { ...real, stampNow: vi.fn(real.stampNow), readDisk: vi.fn(real.readDisk) }
})
const real = await vi.importActual<typeof disk>('./disk')

const posix = process.platform !== 'win32'
/** Permissions stop nobody when the tests run as root. */
const modes = posix && process.getuid?.() !== 0

let root: string
let cwd: string
let edits: ProjectFileEdits
let saved: ReturnType<typeof vi.fn<(real: string, version: string) => void>>
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-edits-'))
  cwd = join(root, 'shop')
  mkdirSync(join(cwd, 'src'), { recursive: true })
  saved = vi.fn<(real: string, version: string) => void>()
  edits = new ProjectFileEdits(() => cwd, saved)
})
afterEach(() => {
  vi.mocked(disk.stampNow).mockReset().mockImplementation(real.stampNow)
  vi.mocked(disk.readDisk).mockReset().mockImplementation(real.readDisk)
  rmSync(root, { recursive: true, force: true })
})

const at = (path: string) => join(cwd, ...path.split('/'))
const put = (path: string, data: string | Buffer) => writeFileSync(at(path), data)
const get = (path: string) => readFileSync(at(path))
async function read(path: string, from = edits) {
  const file = await from.readText(path)
  if (file.kind !== 'text') throw new Error(`Not text: ${file.kind}`)
  return file
}
const versionAt = async (path: string) => (await read(path)).version
/** No temporary file is left beside the file. */
const onlyFiles = (dir = 'src') => readdirSync(at(dir)).sort()

describe('reading a project file for the editor', () => {
  it('gives its text with "\\n" line ends and no byte order mark, and a version that follows its bytes, not its time', async () => {
    put('src/a.ts', '﻿one\r\ntwo\r\n')
    const first = await read('src/a.ts')
    expect(first).toEqual({ kind: 'text', text: 'one\ntwo\n', version: expect.any(String), size: 13 })
    utimesSync(at('src/a.ts'), 1, 1)
    expect((await read('src/a.ts')).version).toBe(first.version)
    put('src/a.ts', 'one\r\ntwo\r\n')
    expect((await read('src/a.ts')).version).not.toBe(first.version)
  })

  it('says why a file has no text: binary, too large, missing (its folder too), not a file, outside', async () => {
    put('src/x.bin', Buffer.from([1, 0, 2]))
    put('src/big.txt', 'line\r\n'.repeat(MAX_FILE / 4))
    put('src/big.bin', Buffer.alloc(MAX_FILE + 1))
    put('src/limit.txt', 'x'.repeat(MAX_FILE))
    expect(await edits.readText('src/x.bin')).toEqual({ kind: 'binary', version: expect.any(String), size: 3 })
    expect(await edits.readText('src/big.txt')).toEqual({ kind: 'too-large', version: expect.any(String), size: MAX_FILE * 1.5, text: expect.stringMatching(/^(line\n)+$/) })
    expect(await edits.readText('src/big.bin')).toEqual({ kind: 'too-large', version: expect.any(String), size: MAX_FILE + 1 })
    expect(await edits.readText('src/limit.txt')).toMatchObject({ kind: 'text', size: MAX_FILE })
    expect(await edits.readText('src/gone.ts')).toEqual({ kind: 'missing' })
    expect(await edits.readText('no/such/gone.ts')).toEqual({ kind: 'missing' })
    await expect(edits.readText('src')).rejects.toThrow('That is not a file.')
    await expect(edits.readText('../x')).rejects.toThrow('outside the session folder')
  })

  it.runIf(posix)('never waits on a named pipe', async () => {
    execFileSync('mkfifo', [at('src/pipe')])
    await expect(edits.readText('src/pipe')).rejects.toThrow('That is not a file.')
  })

  it('shows a file that is not UTF-8, and says saving it would damage it', async () => {
    put('src/latin.txt', Buffer.from('caf\xe9\n', 'latin1'))
    const file = await read('src/latin.txt')
    expect(file).toMatchObject({ text: 'caf�\n', readOnly: 'encoding' })
    await expect(edits.write('src/latin.txt', 'tea\n', file.version)).rejects.toThrow('not UTF-8')
    expect(get('src/latin.txt')).toEqual(Buffer.from('caf\xe9\n', 'latin1'))
    // A real replacement character is UTF-8 like any other.
    put('src/real.txt', 'caf�\n')
    expect((await read('src/real.txt')).readOnly).toBeUndefined()
  })
})

describe('saving a project file', () => {
  it('writes the text and gives the version now on disk', async () => {
    put('src/a.ts', 'one\n')
    const result = await edits.write('src/a.ts', 'two é 😀\n', await versionAt('src/a.ts'))
    expect(get('src/a.ts').toString()).toBe('two é 😀\n')
    expect(result).toEqual({ ok: true, version: await versionAt('src/a.ts') })
    expect(saved).toHaveBeenCalledOnce()
    expect(onlyFiles()).toEqual(['a.ts'])
  })

  it('keeps the byte order mark and the line endings, line by line when they are mixed', async () => {
    put('src/a.ts', '﻿one\r\ntwo\r\n')
    await edits.write('src/a.ts', 'one\n2\nthree\n', await versionAt('src/a.ts'))
    expect(get('src/a.ts').toString()).toBe('﻿one\r\n2\r\nthree\r\n')
    put('src/mixed.ts', 'a\r\nb\nc\r\n')
    await edits.write('src/mixed.ts', 'a\nb\nC\n', await versionAt('src/mixed.ts'))
    expect(get('src/mixed.ts').toString()).toBe('a\r\nb\nC\r\n')
  })

  it('writes nothing when nothing changed', async () => {
    put('src/a.ts', 'a\r\nb\n')
    const { version, text } = await read('src/a.ts')
    const before = statSync(at('src/a.ts'), { bigint: true })
    expect(await edits.write('src/a.ts', text, version)).toEqual({ ok: true, version })
    expect(statSync(at('src/a.ts'), { bigint: true })).toMatchObject({ ino: before.ino, mtimeNs: before.mtimeNs })
  })

  it.runIf(posix)('keeps the mode, and a link: what it points to is written', async () => {
    mkdirSync(join(root, 'shared'))
    writeFileSync(join(root, 'shared', 'run.sh'), 'echo 1\n')
    chmodSync(join(root, 'shared', 'run.sh'), 0o750)
    symlinkSync(join('..', '..', 'shared', 'run.sh'), at('src/run.sh'))
    expect(await edits.write('src/run.sh', 'echo 2\n', await versionAt('src/run.sh'))).toMatchObject({ ok: true })
    expect(lstatSync(at('src/run.sh')).isSymbolicLink()).toBe(true)
    expect(readFileSync(join(root, 'shared', 'run.sh'), 'utf8')).toBe('echo 2\n')
    expect(statSync(join(root, 'shared', 'run.sh')).mode & 0o777).toBe(0o750)
    expect(onlyFiles()).toEqual(['run.sh'])
    expect(readdirSync(join(root, 'shared'))).toEqual(['run.sh'])
  })

  it('refuses git\'s own data and Renshi\'s files folder, by name, in any case, at any depth and through a link', async () => {
    for (const dir of ['.git/hooks', `${FILES_FOLDER}/sessions`, LEGACY_FILES_FOLDER, 'sub/.git']) {
      mkdirSync(at(dir), { recursive: true })
      put(`${dir}/x`, 'one\n')
      const file = await read(`${dir}/x`)
      expect(file.readOnly).toBe('protected')
      await expect(edits.write(`${dir}/x`, 'two\n', file.version)).rejects.toThrow('belongs to git or to Renshi')
    }
    for (const path of ['.GIT/hooks/x', '.git./hooks/x', '.git::$INDEX_ALLOCATION/hooks/x', '.Renshi/new']) {
      await expect(edits.write(path, 'two\n', null)).rejects.toThrow('belongs to git or to Renshi')
    }
    if (posix) {
      symlinkSync(at('.git/hooks'), at('docs'))
      expect((await read('docs/x')).readOnly).toBe('protected')
      await expect(edits.write('docs/x', 'two\n', null)).rejects.toThrow('belongs to git or to Renshi')
    }
    expect(get('.git/hooks/x').toString()).toBe('one\n')
    // Not git's data: edited as any file.
    put('.gitignore', 'dist\n')
    expect((await read('.gitignore')).readOnly).toBeUndefined()
  })

  it.runIf(posix)('never follows a link put in a file’s place since it was shown, until it is shown again', async () => {
    const outside = join(root, 'home')
    mkdirSync(outside)
    put('src/a.ts', 'same\n')
    const { version } = await read('src/a.ts')
    // A link to a file with the same text.
    writeFileSync(join(outside, 'rc'), 'same\n')
    unlinkSync(at('src/a.ts'))
    symlinkSync(join(outside, 'rc'), at('src/a.ts'))
    await expect(edits.write('src/a.ts', 'mine\n', version)).rejects.toThrow('now a link out of the project. Open it again')
    // A link to nothing: "Save it again", asked twice, and looked at in between.
    unlinkSync(at('src/a.ts'))
    symlinkSync(join(outside, 'new', 'rc'), at('src/a.ts'))
    for (let i = 0; i < 2; i++) {
      await expect(edits.write('src/a.ts', 'mine\n', null)).rejects.toThrow('now a link out of the project, to a file that is not there')
      expect(await edits.readText('src/a.ts')).toEqual({ kind: 'missing' })
    }
    expect(readFileSync(join(outside, 'rc'), 'utf8')).toBe('same\n')
    expect(readdirSync(outside)).toEqual(['rc'])
    // Shown with where it leads: the user decides.
    unlinkSync(at('src/a.ts'))
    symlinkSync(join(outside, 'rc'), at('src/a.ts'))
    expect((await read('src/a.ts')).linkedTo).toMatch(/rc$/)
    expect((await edits.write('src/a.ts', 'mine\n', version)).ok).toBe(true)
    expect(readFileSync(join(outside, 'rc'), 'utf8')).toBe('mine\n')
    // Deleted there meanwhile: the file is made again, its folder never.
    unlinkSync(join(outside, 'rc'))
    expect((await edits.write('src/a.ts', 'again\n', null)).ok).toBe(true)
    rmSync(outside, { recursive: true })
    await expect(edits.write('src/a.ts', 'again\n', null)).rejects.toThrow('no longer there')
    expect(existsSync(outside)).toBe(false)
  })

  it('refuses a path outside the folder, a binary or large file, a text that became too large or cannot be encoded', async () => {
    await expect(edits.write('../x', 'x', null)).rejects.toThrow('outside the session folder')
    put('src/x.bin', Buffer.from([1, 0, 2]))
    const binary = await edits.readText('src/x.bin')
    await expect(edits.write('src/x.bin', 'x', binary.kind === 'binary' ? binary.version : '')).rejects.toThrow('not text')
    put('src/big.txt', 'x'.repeat(MAX_FILE + 1))
    const big = await edits.readText('src/big.txt')
    await expect(edits.write('src/big.txt', 'x', big.kind === 'too-large' ? big.version : '')).rejects.toThrow('over 1 MB')
    put('src/a.ts', 'one\n')
    const version = await versionAt('src/a.ts')
    await expect(edits.write('src/a.ts', 'é'.repeat(MAX_FILE / 2 + 1), version)).rejects.toThrow('over 1 MB')
    await expect(edits.write('src/a.ts', 'half \ud83d', version)).rejects.toThrow('broken character')
    expect(get('src/a.ts').toString()).toBe('one\n')
  })

  it.runIf(modes)('refuses a file, or a folder, its permissions protect', async () => {
    put('src/a.ts', 'one\n')
    chmodSync(at('src/a.ts'), 0o444)
    const file = await read('src/a.ts')
    expect(file.readOnly).toBe('permission')
    await expect(edits.write('src/a.ts', 'two\n', file.version)).rejects.toThrow('read-only')
    chmodSync(at('src/a.ts'), 0o644)
    chmodSync(at('src'), 0o555)
    try {
      await expect(edits.write('src/a.ts', 'two\n', file.version)).rejects.toThrow('folder does not allow writing')
    } finally {
      chmodSync(at('src'), 0o755)
    }
    expect(get('src/a.ts').toString()).toBe('one\n')
  })

  it('never shows half a file while it saves', async () => {
    const text = (n: number) => `${n}\n`.repeat(400_000)
    put('src/a.ts', text(0))
    let version = await versionAt('src/a.ts')
    const seen = new Set<string>()
    for (let n = 1; n < 6; n++) {
      let done = false
      const save = edits.write('src/a.ts', text(n), version).finally(() => (done = true))
      while (!done) {
        const now = get('src/a.ts').toString()
        seen.add(now === text(n) || now === text(n - 1) ? 'whole' : 'half')
        await new Promise(setImmediate)
      }
      const result = await save
      if (!result.ok) throw new Error('conflict')
      version = result.version
    }
    expect([...seen]).toEqual(['whole'])
  })

  it('leaves the old file and no temporary one when the last step fails', async () => {
    put('src/a.ts', 'one\n')
    const version = await versionAt('src/a.ts')
    vi.mocked(disk.stampNow).mockImplementationOnce(() => {
      throw new Error('disk gone')
    })
    await expect(edits.write('src/a.ts', 'two\n', version)).rejects.toThrow('disk gone')
    expect(get('src/a.ts').toString()).toBe('one\n')
    expect(onlyFiles()).toEqual(['a.ts'])
  })
})

describe('a file that moved on', () => {
  it('is left alone: what is on disk comes back', async () => {
    put('src/a.ts', 'one\r\n')
    const version = await versionAt('src/a.ts')
    put('src/a.ts', 'agent\r\n')
    const result = await edits.write('src/a.ts', 'mine\n', version)
    expect(result).toEqual({ ok: false, disk: await read('src/a.ts') })
    expect(result).toMatchObject({ disk: { text: 'agent\n' } })
    expect(get('src/a.ts').toString()).toBe('agent\r\n')
    expect(saved).not.toHaveBeenCalled()
  })

  it('tells one deleted, or no longer text', async () => {
    put('src/a.ts', 'one\n')
    const version = await versionAt('src/a.ts')
    unlinkSync(at('src/a.ts'))
    expect(await edits.write('src/a.ts', 'mine\n', version)).toEqual({ ok: false, disk: { kind: 'missing' } })
    expect(existsSync(at('src/a.ts'))).toBe(false)
    put('src/a.ts', Buffer.from([0, 1]))
    expect(await edits.write('src/a.ts', 'mine\n', version)).toMatchObject({ ok: false, disk: { kind: 'binary' } })
  })

  it('is no conflict when it already says the same', async () => {
    put('src/a.ts', 'one\r\n')
    const version = await versionAt('src/a.ts')
    put('src/a.ts', 'two\r\n')
    expect(await edits.write('src/a.ts', 'two\n', version)).toEqual({ ok: true, version: await versionAt('src/a.ts') })
  })

  it('is seen up to the rename: a change while the save was being written', async () => {
    put('src/a.ts', 'one\n')
    const version = await versionAt('src/a.ts')
    vi.mocked(disk.stampNow).mockImplementationOnce((path) => {
      put('src/a.ts', 'agent, at the last moment\n')
      return real.stampNow(path)
    })
    expect(await edits.write('src/a.ts', 'mine\n', version)).toMatchObject({ ok: false, disk: { text: 'agent, at the last moment\n' } })
    expect(get('src/a.ts').toString()).toBe('agent, at the last moment\n')
    expect(onlyFiles()).toEqual(['a.ts'])
  })

  it('deleted while the save was being written is not brought back', async () => {
    put('src/a.ts', 'one\n')
    const version = await versionAt('src/a.ts')
    vi.mocked(disk.stampNow).mockImplementationOnce((path) => {
      unlinkSync(at('src/a.ts'))
      return real.stampNow(path)
    })
    expect(await edits.write('src/a.ts', 'mine\n', version)).toEqual({ ok: false, disk: { kind: 'missing' } })
    expect(onlyFiles()).toEqual([])
  })

  it('touched but not changed while the save was being written is saved', async () => {
    put('src/a.ts', 'one\n')
    const version = await versionAt('src/a.ts')
    vi.mocked(disk.stampNow).mockImplementationOnce((path) => {
      put('src/a.ts', 'one\n')
      return real.stampNow(path)
    })
    expect(await edits.write('src/a.ts', 'mine\n', version)).toMatchObject({ ok: true })
    expect(get('src/a.ts').toString()).toBe('mine\n')
  })
})

describe('two saves in a row', () => {
  it('do not conflict when the second was asked before the first answered, or before its answer was heard', async () => {
    put('src/a.ts', 'zero\n')
    const version = await versionAt('src/a.ts')
    const results = await Promise.all(['one\n', 'two\n', 'three\n'].map((text) => edits.write('src/a.ts', text, version)))
    expect(results.map((r) => r.ok)).toEqual([true, true, true])
    expect(get('src/a.ts').toString()).toBe('three\n')
    expect(await edits.write('src/a.ts', 'four\n', version)).toMatchObject({ ok: true })
    expect(get('src/a.ts').toString()).toBe('four\n')
  })

  it('conflict when the agent wrote between them, even if it then put the first save\'s text back', async () => {
    put('src/a.ts', 'zero\n')
    const version = await versionAt('src/a.ts')
    await edits.write('src/a.ts', 'one\n', version)
    put('src/a.ts', 'agent\n')
    expect(await edits.write('src/a.ts', 'two\n', version)).toMatchObject({ ok: false, disk: { text: 'agent\n' } })
    put('src/a.ts', 'one\n')
    expect(await edits.write('src/a.ts', 'two\n', version)).toMatchObject({ ok: false, disk: { text: 'one\n' } })
  })

  it('conflict when they come from two sessions working in the same folder', async () => {
    put('src/a.ts', 'zero\n')
    const other = new ProjectFileEdits(() => cwd, () => {})
    const version = await versionAt('src/a.ts')
    const results = await Promise.all([edits.write('src/a.ts', 'mine\n', version), other.write('src/a.ts', 'theirs\n', version)])
    expect(results).toMatchObject([{ ok: true }, { ok: false, disk: { text: 'mine\n' } }])
  })
})

describe('"Save again" after a deletion', () => {
  it('makes the file again as it was (folder, mode, byte order mark, line endings)', async () => {
    put('src/run.sh', '﻿one\r\ntwo\r\n')
    if (posix) chmodSync(at('src/run.sh'), 0o755)
    await read('src/run.sh')
    rmSync(at('src'), { recursive: true })
    const result = await edits.write('src/run.sh', 'one\n2\n', null)
    expect(get('src/run.sh').toString()).toBe('﻿one\r\n2\r\n')
    expect(result).toEqual({ ok: true, version: await versionAt('src/run.sh') })
    if (posix) expect(statSync(at('src/run.sh')).mode & 0o777).toBe(0o755)
    expect(onlyFiles()).toEqual(['run.sh'])
    // A second quick one follows the first.
    expect(await edits.write('src/run.sh', 'one\n3\n', null)).toMatchObject({ ok: true })
  })

  it('writes nothing over a file that came back, even at the last moment', async () => {
    put('src/a.ts', 'agent\n')
    expect(await edits.write('src/a.ts', 'mine\n', null)).toMatchObject({ ok: false, disk: { text: 'agent\n' } })
    vi.mocked(disk.readDisk).mockImplementationOnce(async () => ({ kind: 'missing', version: null, stamp: null }))
    expect(await edits.write('src/a.ts', 'mine\n', null)).toMatchObject({ ok: false, disk: { text: 'agent\n' } })
    expect(get('src/a.ts').toString()).toBe('agent\n')
    expect(onlyFiles()).toEqual(['a.ts'])
  })

  it.runIf(posix)('writes where a link that now points nowhere pointed', async () => {
    symlinkSync('target.ts', at('src/link.ts'))
    expect(await edits.readText('src/link.ts')).toEqual({ kind: 'missing' })
    expect(await edits.write('src/link.ts', 'x\n', null)).toMatchObject({ ok: true })
    expect(get('src/target.ts').toString()).toBe('x\n')
    expect(lstatSync(at('src/link.ts')).isSymbolicLink()).toBe(true)
  })

  it('a hard link is cut, its other name keeps the old text', async () => {
    put('src/a.ts', 'one\n')
    linkSync(at('src/a.ts'), join(root, 'store.ts'))
    await edits.write('src/a.ts', 'two\n', await versionAt('src/a.ts'))
    expect(readFileSync(join(root, 'store.ts'), 'utf8')).toBe('one\n')
  })
})
