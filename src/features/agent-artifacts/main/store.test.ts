import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { AgentArtifactType } from '../shared'
import { AgentArtifactStore, changedEntries, GONE_MS, MAX_VERSIONS, SETTLE_MS, USER_VERSION_WINDOW, type AgentArtifactData } from './store'

const CHAT = 'chat-1' as ChatId
const MINUTE = 60_000

describe('AgentArtifactStore', () => {
  let cwd: string
  let files: string
  let data: AgentArtifactData
  let host: { changed: () => void; created: (kind: AgentArtifactType) => void }
  let store: AgentArtifactStore

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    cwd = mkdtempSync(join(tmpdir(), 'renshi-agent-artifacts-'))
    files = join(cwd, '.renshi', 'sessions', 's1')
    data = { agentArtifacts: [], comments: [] }
    host = { changed: vi.fn(), created: vi.fn() }
    store = new AgentArtifactStore({
      cwd: () => cwd,
      filesDir: () => files,
      ensureFilesDir: () => mkdirSync(files, { recursive: true }),
      unsavedDir: join(cwd, 'unsaved'),
      data,
      changed: host.changed,
      created: host.created
    })
  })
  /** Folders a test made unreadable or read-only, given back their rights before the cleanup. */
  const locked: string[] = []
  const lock = (dir: string, mode: number) => {
    locked.push(dir)
    chmodSync(dir, mode)
  }
  afterEach(() => {
    store.dispose()
    vi.useRealTimers()
    for (const dir of locked.splice(0)) chmodSync(dir, 0o755)
    rmSync(cwd, { recursive: true, force: true })
  })

  const artifactsDir = () => join(files, 'artifacts')
  const write = (rel: string, text: string | Buffer) => {
    const path = join(artifactsDir(), rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, text)
    return path
  }
  /** The agent writes a document and the turn's end has seen it, settled. */
  function agentDocument(name = 'plan.md', text = '# Plan\n') {
    store.start()
    write(name, text)
    store.turnEnded()
    return data.agentArtifacts.find((a) => a.path === name)!
  }

  it('lists a top-level markdown file as a document, any other file as a file, a folder as a folder, and no leftover', () => {
    write('plan.md', '# The plan\n')
    write('suite/a.spec.ts', 'test()')
    write('suite/data/users.csv', 'a,b')
    write('promo-codes.csv', 'code,percent\n')
    write('Thumbs.db', 'x')
    write('.hidden.md', 'ignored')
    store.start()
    const byPath = Object.fromEntries(data.agentArtifacts.map((a) => [a.path, a]))
    expect(Object.keys(byPath).sort()).toEqual(['plan.md', 'promo-codes.csv', 'suite'])
    expect(byPath['plan.md']).toMatchObject({ type: 'document', title: 'The plan' })
    expect(byPath['promo-codes.csv']).toMatchObject({ type: 'file', title: 'promo-codes.csv' })
    expect(byPath.suite).toMatchObject({ type: 'folder', files: 2 })
    // Found at launch: nothing counts as being written, nothing was "created" by the agent now.
    expect(data.agentArtifacts.every((a) => !a.writing)).toBe(true)
    expect(host.created).not.toHaveBeenCalled()
  })

  it("marks the agent's new artifact as being written until it stops writing for 2 s, then versions it", () => {
    store.start()
    write('report.md', '# Report\n')
    store.rescan()
    const report = data.agentArtifacts[0]
    expect(report).toMatchObject({ path: 'report.md', writing: true, updatedBy: 'agent' })
    expect(host.created).toHaveBeenCalledWith('document')
    vi.advanceTimersByTime(SETTLE_MS - 1)
    expect(report.writing).toBe(true)
    vi.advanceTimersByTime(1)
    expect(report.writing).toBe(false)
    expect(store.versions(report.id, '').map((v) => v.author)).toEqual(['agent'])
  })

  /** The text the editor reads, with what goes back with its save. */
  const textOf = async (id: string, file = '') => {
    const read = await store.read(id, file)
    if (read.kind !== 'text') throw new Error(read.kind)
    return read
  }
  const mtimeOf = (rel = 'plan.md') => statSync(join(artifactsDir(), rel)).mtimeMs

  it("merges the user's saves within 5 minutes into one version, and keeps 50", () => {
    const doc = agentDocument()
    const save = (text: string) => store.writeText(doc.id, '', text, mtimeOf())
    save('# Plan\nA\n')
    vi.advanceTimersByTime(USER_VERSION_WINDOW - MINUTE)
    save('# Plan\nAB\n')
    let versions = store.versions(doc.id, '')
    expect(versions.map((v) => v.author)).toEqual(['agent', 'user'])
    expect(store.readVersion(doc.id, '', versions[1].id)).toBe('# Plan\nAB\n')
    vi.advanceTimersByTime(USER_VERSION_WINDOW + MINUTE)
    save('# Plan\nABC\n')
    expect(store.versions(doc.id, '')).toHaveLength(3)

    for (let i = 0; i < 60; i++) {
      vi.advanceTimersByTime(USER_VERSION_WINDOW + MINUTE)
      save(`# Plan\n${i}\n`)
    }
    versions = store.versions(doc.id, '')
    expect(versions).toHaveLength(MAX_VERSIONS)
    expect(versions.at(-1)!.number).toBe(63)
    expect(versions[0].number).toBe(63 - MAX_VERSIONS + 1)
    expect(doc.versions).toBe(MAX_VERSIONS)
  })

  it('keeps a broken versions.json aside, and the versions it listed are never written over', () => {
    const doc = agentDocument()
    const historyDir = join(files, 'artifact-history', doc.id)
    const [hashDir] = readdirSync(historyDir)
    const dir = join(historyDir, hashDir!)
    writeFileSync(join(dir, 'versions.json'), '{"file": "", "versions": [')
    vi.advanceTimersByTime(USER_VERSION_WINDOW + MINUTE)
    store.writeText(doc.id, '', '# Plan\nMine\n', mtimeOf())
    expect(readFileSync(join(dir, '1.md'), 'utf8')).toBe('# Plan\n')
    expect(readdirSync(dir).filter((f) => f.startsWith('versions.json.corrupt-'))).toHaveLength(1)
    // What the save replaced is a version again, as the index no longer knew it.
    const versions = store.versions(doc.id, '')
    expect(versions.map((v) => [v.number, v.author, store.readVersion(doc.id, '', v.id)])).toEqual([
      [2, 'agent', '# Plan\n'],
      [3, 'user', '# Plan\nMine\n']
    ])
  })

  it('keeps the file as the agent wrote it when it changed since the editor read it, the user’s text as a version', () => {
    const doc = agentDocument()
    const mtime = mtimeOf()
    const path = write('plan.md', '# Plan by the agent, again\n')
    utimesSync(path, new Date(mtime + 5000), new Date(mtime + 5000))
    const result = store.writeText(doc.id, '', '# My edit\n', mtime)
    expect(result.conflict).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('# Plan by the agent, again\n')
    const last = store.versions(doc.id, '').at(-1)!
    expect(last).toMatchObject({ author: 'user', label: 'Your unsaved edits' })
    expect(store.readVersion(doc.id, '', last.id)).toBe('# My edit\n')
    // The same text as on disk is no conflict: nothing to keep.
    expect(store.writeText(doc.id, '', '# Plan by the agent, again\n', mtime).conflict).toBeUndefined()
  })

  it('edits and versions any text file as it does documents, at the top and in a folder', async () => {
    store.start()
    write('promotions.json', '{ "percent": 10 }\n')
    write('suite/codes.csv', 'code\r\nTRAIL10\r\n')
    write('suite/shot.png', Buffer.from([0x89, 0x50, 0, 1]))
    store.turnEnded()
    const [json, suite] = ['promotions.json', 'suite'].map((path) => data.agentArtifacts.find((a) => a.path === path)!)
    expect(store.versions(json!.id, '').map((v) => v.author)).toEqual(['agent'])
    expect(store.versions(suite!.id, 'shot.png')).toEqual([])

    const csv = await textOf(suite!.id, 'codes.csv')
    expect(csv.text).toBe('code\r\nTRAIL10\r\n')
    expect(store.writeText(suite!.id, 'codes.csv', 'code\r\nTRAIL20\r\n', csv.mtime).conflict).toBeUndefined()
    expect(readFileSync(join(artifactsDir(), 'suite/codes.csv'), 'utf8')).toBe('code\r\nTRAIL20\r\n')
    expect(store.versions(suite!.id, 'codes.csv').map((v) => v.author)).toEqual(['agent', 'user'])
    const restored = await store.restore(suite!.id, 'codes.csv', store.versions(suite!.id, 'codes.csv')[0]!.id)
    expect(restored).toMatchObject({ kind: 'text', text: 'code\r\nTRAIL10\r\n' })
  })

  it('never replaces text that is in no version: a file found at a start is kept before the first save', async () => {
    write('promotions.json', 'agent\n')
    store.start()
    const json = data.agentArtifacts[0]!
    expect(store.versions(json.id, '')).toEqual([])
    store.writeText(json.id, '', 'mine\n', mtimeOf('promotions.json'))
    expect(store.versions(json.id, '').map((v) => [v.author, store.readVersion(json.id, '', v.id)])).toEqual([
      ['agent', 'agent\n'],
      ['user', 'mine\n']
    ])
  })

  it('says what a file is when it is not text to edit, and refuses to save it', async () => {
    write('data.bin', Buffer.from([1, 0, 2]))
    write('big.log', 'one line\n'.repeat(150_000))
    write('latin.txt', Buffer.from('caf\xe9\n', 'latin1'))
    store.start()
    const id = (path: string) => data.agentArtifacts.find((a) => a.path === path)!.id
    expect(await store.read(id('data.bin'), '')).toMatchObject({ kind: 'binary', size: 3 })
    const big = await store.read(id('big.log'), '')
    expect(big).toMatchObject({ kind: 'too-large', size: 1_350_000 })
    expect(big.kind === 'too-large' && big.text.length).toBe(Math.floor((1024 * 1024) / 9) * 9)
    expect(await store.read(id('latin.txt'), '')).toMatchObject({ kind: 'text', readOnly: 'encoding' })
    for (const path of ['data.bin', 'big.log', 'latin.txt']) expect(() => store.writeText(id(path), '', 'x', mtimeOf(path))).toThrow('not edited')
  })

  it('keeps the user’s text as a version when the file was deleted meanwhile, and writes it again when asked', async () => {
    store.start()
    write('suite/a.md', 'one\n')
    write('suite/b.md', 'b\n')
    store.turnEnded()
    const suite = data.agentArtifacts[0]!
    const { mtime } = await textOf(suite.id, 'a.md')
    rmSync(join(artifactsDir(), 'suite/a.md'))
    expect(store.writeText(suite.id, 'a.md', 'mine\n', mtime)).toEqual({ mtime: 0, conflict: true })
    expect(store.versions(suite.id, 'a.md').at(-1)).toMatchObject({ label: 'Your unsaved edits' })
    expect(await store.read(suite.id, 'a.md')).toEqual({ kind: 'missing' })
    store.writeText(suite.id, 'a.md', 'mine\n', 0)
    expect(readFileSync(join(artifactsDir(), 'suite/a.md'), 'utf8')).toBe('mine\n')
  })

  it('a restore keeps what was there as its own version, typed a moment ago or not', async () => {
    const doc = agentDocument()
    const { mtime } = await textOf(doc.id)
    store.writeText(doc.id, '', '# Mine, an hour of typing\n', mtime)
    await store.restore(doc.id, '', store.versions(doc.id, '')[0]!.id)
    expect(readFileSync(join(artifactsDir(), 'plan.md'), 'utf8')).toBe('# Plan\n')
    expect(store.versions(doc.id, '').map((v) => store.readVersion(doc.id, '', v.id))).toContain('# Mine, an hour of typing\n')
  })

  describe('text the user typed and did not save', () => {
    const again = () => {
      store.dispose()
      store = new AgentArtifactStore({ cwd: () => cwd, filesDir: () => files, ensureFilesDir: () => mkdirSync(files, { recursive: true }), unsavedDir: join(cwd, 'unsaved'), data, ...host })
      store.start()
    }
    const base = { text: '# Plan\n', version: '1' }

    it('brings back an artifact the agent renamed, with its comments and versions, and can write it again', async () => {
      const doc = agentDocument()
      store.addComment(doc.id, { file: '', anchor: { type: 'file' }, body: 'x' })
      const { mtime } = await textOf(doc.id)
      renameSync(join(artifactsDir(), 'plan.md'), join(artifactsDir(), 'plan-v2.md'))
      store.rescan()
      expect(data.agentArtifacts.map((a) => a.path)).toEqual(['plan-v2.md'])
      // The window saves what was typed before it heard of it.
      expect(store.writeText(doc.id, '', 'mine', mtime)).toEqual({ mtime: 0, conflict: true })
      expect(data.agentArtifacts.map((a) => [a.path, a.gone])).toEqual([['plan-v2.md', undefined], ['plan.md', true]])
      expect(data.comments).toHaveLength(1)
      expect(store.versions(doc.id, '').map((v) => v.label)).toEqual([undefined, 'Your unsaved edits'])
      // Kept by later scans and the next launch.
      store.rescan()
      vi.advanceTimersByTime(GONE_MS * 2)
      again()
      expect(store.readVersion(doc.id, '', store.versions(doc.id, '').at(-1)!.id)).toBe('mine')
      store.writeText(doc.id, '', 'mine', 0)
      expect(readFileSync(join(artifactsDir(), 'plan.md'), 'utf8')).toBe('mine')
      expect(store.find(doc.id).gone).toBeUndefined()
    })

    it('holds an artifact the agent deletes from the first copy on, until it is deleted', () => {
      const doc = agentDocument()
      store.keepUnsaved(doc.id, '', { text: 'mine', base })
      rmSync(join(artifactsDir(), 'plan.md'))
      store.rescan()
      expect(store.find(doc.id)).toMatchObject({ gone: true, writing: false })
      again()
      expect(store.unsaved()).toEqual([{ artifactId: doc.id, path: 'plan.md', file: '', text: 'mine', base }])
      store.delete(doc.id)
      expect(store.unsaved()).toEqual([])
      expect(existsSync(join(files, 'artifact-history', doc.id))).toBe(false)
    })

    it('is kept as a version also when the file is not text any more, or too large', async () => {
      const doc = agentDocument()
      for (const now of [Buffer.from([0xff, 0xfe, 0x41, 0]), 'x'.repeat(1024 * 1024 + 1)]) {
        const typed = `mine ${now.length}`
        write('plan.md', now)
        store.rescan()
        expect(store.writeText(doc.id, '', typed, -1).conflict).toBe(true)
        expect(store.readVersion(doc.id, '', store.versions(doc.id, '').at(-1)!.id)).toBe(typed)
      }
    })

    it('keeps the versions of a file deleted in a folder, and a row to reach them, until the user drops them', () => {
      store.start()
      for (const name of ['suite/a.md', 'suite/b.md', 'suite/c.md']) write(name, 'x')
      store.turnEnded()
      const suite = data.agentArtifacts[0]!
      rmSync(join(artifactsDir(), 'suite/a.md'))
      rmSync(join(artifactsDir(), 'suite/b.md'))
      store.rescan()
      store.writeText(suite.id, 'a.md', 'MINE', -1)
      again()
      expect(store.versions(suite.id, 'a.md')).toHaveLength(2)
      expect(store.versions(suite.id, 'b.md')).toEqual([])
      expect(store.entries(suite.id).map((e) => [e.path, e.gone])).toEqual([['c.md', undefined], ['a.md', true]])
      expect(() => store.forgetFile(suite.id, 'c.md')).toThrow()
      store.forgetFile(suite.id, 'a.md')
      expect(store.entries(suite.id).map((e) => e.path)).toEqual(['c.md'])
    })
  })

  it('keeps the record of a file deleted and written again, as some programs save', () => {
    const doc = agentDocument()
    store.addComment(doc.id, { file: '', anchor: { type: 'file' }, body: 'x' })
    rmSync(join(artifactsDir(), 'plan.md'))
    store.rescan()
    write('plan.md', '# Plan, again\n')
    store.rescan()
    expect(data.agentArtifacts.map((a) => [a.id, a.gone])).toEqual([[doc.id, undefined]])
    expect(data.comments).toHaveLength(1)
  })

  it('titles a document whose heading line is made to be slow in no time', () => {
    const started = performance.now()
    expect(agentDocument('slow.md', `# a${' '.repeat(4000)}x ##\n`).title).toMatch(/^a +x$/)
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('does not list the pictures a top-level document shows, as long as it shows them', () => {
    store.start()
    write('report.md', '# Report\n![cart](cart%20line.png)\n')
    write('cart line.png', 'x')
    write('other.png', 'x')
    store.turnEnded()
    const paths = () => data.agentArtifacts.map((a) => a.path).sort()
    expect(paths()).toEqual(['other.png', 'report.md'])
    write('report.md', '# Report, without its picture\n')
    utimesSync(join(artifactsDir(), 'report.md'), new Date(), new Date(Date.now() + 5000))
    store.rescan(['report.md'])
    expect(paths()).toEqual(['cart line.png', 'other.png', 'report.md'])
  })

  describe('media the user adds to a document', () => {
    const PNG = (rest = '') => Buffer.from(`\x89PNG\r\n\x1a\n${rest}`, 'latin1')
    const web = async () => new Response(PNG('web'))
    const paths = () => data.agentArtifacts.map((a) => a.path).sort()
    /** Each way the folder is looked at again: a watch event, a turn's end. */
    const lookAgain = (name: string) => {
      store.rescan([name])
      store.rescan()
      store.turnEnded()
    }
    const quiet = () => {
      expect(host.created).not.toHaveBeenCalled()
      expect(data.agentArtifacts.every((a) => !a.writing)).toBe(true)
    }

    it('goes right beside one at the top and never comes up in the list, before it is saved, after, or cut out again', async () => {
      const doc = agentDocument()
      vi.mocked(host.created).mockClear()
      vi.mocked(host.changed).mockClear()
      const { updatedAt } = doc
      expect(await store.addMedia(doc.id, '', { name: 'cart.png', data: PNG('cart') }, web)).toEqual({ src: 'cart.png' })
      expect(readFileSync(join(artifactsDir(), 'cart.png'))).toEqual(PNG('cart'))
      lookAgain('cart.png')
      expect(paths()).toEqual(['plan.md'])
      expect(host.changed).not.toHaveBeenCalled()
      expect(doc).toMatchObject({ updatedAt, updatedBy: 'agent' })

      for (const text of ['# Plan\n![cart](cart.png)\n', '# Plan\n', '# Plan\nMoved\n![cart](cart.png)\n', '# Plan\n']) {
        store.writeText(doc.id, '', text, mtimeOf())
        lookAgain('plan.md')
        lookAgain('cart.png')
        expect(paths(), text).toEqual(['plan.md'])
      }
      quiet()
    })

    it('is listed at the next start when no document shows it, and not as something the agent just made', async () => {
      const doc = agentDocument()
      vi.mocked(host.created).mockClear()
      await store.addMedia(doc.id, '', { name: 'cart.png', data: PNG() }, web)
      await store.addMedia(doc.id, '', { name: 'shown.png', data: PNG('2') }, web)
      store.writeText(doc.id, '', '# Plan\n![](shown.png)\n', mtimeOf())
      store.dispose()
      store = new AgentArtifactStore({ cwd: () => cwd, filesDir: () => files, ensureFilesDir: () => {}, unsavedDir: join(cwd, 'unsaved'), data, ...host })
      store.start()
      expect(paths()).toEqual(['cart.png', 'plan.md'])
      quiet()
    })

    it("is the agent's once the agent writes over it", async () => {
      const doc = agentDocument()
      await store.addMedia(doc.id, '', { name: 'cart.png', data: PNG() }, web)
      store.rescan()
      const path = write('cart.png', PNG('drawn on'))
      utimesSync(path, new Date(), new Date(Date.now() + 5000))
      store.rescan(['cart.png'])
      expect(data.agentArtifacts.find((a) => a.path === 'cart.png')).toMatchObject({ type: 'file', writing: true, updatedBy: 'agent' })
      expect(host.created).toHaveBeenLastCalledWith('file')
    })

    it("leaves a picture of the agent's in the list, and uses it where it is", async () => {
      const doc = agentDocument()
      const path = write('chart.png', PNG('chart'))
      write('suite/shot 1.png', PNG('shot'))
      store.turnEnded()
      expect(await store.addMedia(doc.id, '', { path }, web)).toEqual({ src: 'chart.png' })
      expect(await store.addMedia(doc.id, '', { name: 'chart.png', data: PNG('chart') }, web)).toEqual({ src: 'chart.png' })
      expect(await store.addMedia(doc.id, '', { path: join(artifactsDir(), 'suite/shot 1.png') }, web)).toEqual({ src: 'suite/shot%201.png' })
      expect(await store.addMedia(doc.id, '', { name: 'chart.png', data: PNG('mine') }, web)).toEqual({ src: 'chart-2.png' })
      lookAgain('chart.png')
      expect(paths()).toEqual(['chart.png', 'plan.md', 'suite'])
    })

    it("goes in media/ beside a folder's document, as the user's change", async () => {
      store.start()
      write('suite/README.md', '# Suite\n')
      write('suite/cases/login.md', '# Login\n')
      store.turnEnded()
      vi.mocked(host.created).mockClear()
      const suite = data.agentArtifacts[0]!
      expect(suite).toMatchObject({ files: 2, updatedBy: 'agent' })
      const before = suite.updatedAt
      const states: (boolean | undefined)[] = []
      vi.mocked(host.changed).mockImplementation(() => states.push(suite.writing))

      expect(await store.addMedia(suite.id, 'README.md', { name: 'a b.png', data: PNG('1') }, web)).toEqual({ src: 'media/a-b.png' })
      expect(suite).toMatchObject({ files: 3, updatedBy: 'user', writing: false })
      expect(suite.updatedAt).toBeGreaterThan(before)
      expect(await store.addMedia(suite.id, 'cases/login.md', { url: 'https://example.com/web.png' }, web)).toEqual({ src: 'media/web.png' })
      expect(await store.addMedia(suite.id, 'cases/login.md', { path: join(artifactsDir(), 'suite/media/a-b.png') }, web)).toEqual({ src: '../media/a-b.png' })
      lookAgain('suite')
      expect(suite).toMatchObject({ files: 4, updatedBy: 'user', writing: false })
      expect(store.entries(suite.id).map((e) => e.path)).toEqual(['cases', 'cases/media', 'cases/media/web.png', 'cases/login.md', 'media', 'media/a-b.png', 'README.md'])
      expect(states.length).toBeGreaterThan(0)
      expect(states.some(Boolean)).toBe(false)
      quiet()
    })

    it("is never the agent's, whenever the folder is looked at as it is made", async () => {
      const doc = agentDocument()
      write('suite/README.md', '# Suite\n')
      store.turnEnded()
      const suite = data.agentArtifacts.find((a) => a.path === 'suite')!
      vi.mocked(host.created).mockClear()
      let adding = true
      const looks = (async () => {
        while (adding) {
          store.rescan()
          expect(suite.writing).toBe(false)
          await new Promise((resolve) => setImmediate(resolve))
        }
      })()
      const big = Buffer.alloc(8 * 1024 * 1024)
      PNG().copy(big)
      for (const name of ['a.png', 'b.png', 'c.png']) {
        await store.addMedia(suite.id, 'README.md', { name, data: big }, web)
        await store.addMedia(doc.id, '', { name, data: big }, web)
      }
      adding = false
      await looks
      expect(paths()).toEqual(['plan.md', 'suite'])
      expect(suite).toMatchObject({ files: 4, updatedBy: 'user' })
      quiet()
    })

    it('still sees what the agent writes in the folder meanwhile', async () => {
      store.start()
      write('suite/README.md', '# Suite\n')
      store.turnEnded()
      const suite = data.agentArtifacts[0]!
      await store.addMedia(suite.id, 'README.md', { url: 'https://example.com/a.png' }, async () => {
        utimesSync(write('suite/new.md', '# New\n'), new Date(), new Date(Date.now() + 5000))
        return new Response(PNG())
      })
      expect(suite).toMatchObject({ files: 3, updatedBy: 'agent', writing: true })
    })

    it('is refused for what is no markdown document, for a path out of the artifact, and once the session is gone', async () => {
      const doc = agentDocument()
      write('data.csv', 'a,b')
      write('suite/README.md', '# Suite\n')
      store.turnEnded()
      const id = (path: string) => data.agentArtifacts.find((a) => a.path === path)!.id
      const adding = (artifact: string, file: string) => store.addMedia(artifact, file, { data: PNG() }, web)
      await expect(adding(id('data.csv'), '')).rejects.toThrow('markdown documents only')
      await expect(adding(id('suite'), '')).rejects.toThrow('markdown documents only')
      await expect(adding(id('suite'), '../plan.md')).rejects.toThrow('not part of the artifact')
      await expect(adding('nope', '')).rejects.toThrow('That artifact no longer exists.')
      await expect(store.addMedia(doc.id, '', { url: 'https://example.com/a.png' }, async () => (store.dispose(), new Response(PNG())))).rejects.toThrow('This session is closed.')
      expect(readdirSync(artifactsDir()).sort()).toEqual(['data.csv', 'plan.md', 'suite'])
      rmSync(cwd, { recursive: true })
      await expect(adding(doc.id, '')).rejects.toThrow()
      expect(existsSync(cwd)).toBe(false)
    })
  })

  it('moves a comment with its lines or passage, never to nothing or to another kind of place', () => {
    const doc = agentDocument()
    const comment = store.addComment(doc.id, { file: '', anchor: { type: 'line', line: 2, text: 'a' }, body: 'x' })
    store.threads.update(comment.id, { anchor: { type: 'line', line: 4, end: 5, text: 'a\nb' } })
    expect(comment.anchor).toEqual({ type: 'line', line: 4, end: 5, text: 'a\nb' })
    store.threads.update(comment.id, { anchor: { type: 'line', line: 4, text: '' } })
    store.threads.update(comment.id, { anchor: { type: 'text', quote: 'a', prefix: '', suffix: '' } })
    expect(comment.anchor).toEqual({ type: 'line', line: 4, end: 5, text: 'a\nb' })
  })

  it('takes a comment from open to sent to resolved; only the user resolves, and a reply of theirs reopens it', () => {
    const doc = agentDocument()
    const comment = store.addComment(doc.id, { file: '', anchor: { type: 'file' }, body: '  Add the refund case  ' })
    expect(comment).toMatchObject({ status: 'open', body: 'Add the refund case', replies: [] })
    expect(() => store.addComment(doc.id, { file: '', anchor: { type: 'file' }, body: ' ' })).toThrow('The comment is empty.')

    expect(store.threads.takeOpen((c) => c.artifactId === doc.id, CHAT)).toEqual([comment])
    expect(comment).toMatchObject({ status: 'sent', sentIn: CHAT })
    expect(store.threads.takeOpen((c) => c.artifactId === doc.id, CHAT)).toEqual([])

    store.threads.reply(comment.id, 'Added TC-007.', 'agent')
    expect(comment.status).toBe('sent')
    store.threads.update(comment.id, { status: 'resolved' })
    expect(comment).toMatchObject({ status: 'resolved', resolvedBy: 'user' })

    store.threads.reply(comment.id, 'Also the partial refund', 'user')
    expect(comment).toMatchObject({ status: 'open', resolvedBy: undefined, resolvedAt: undefined })
    expect(comment.replies.map((r) => r.author)).toEqual(['agent', 'user'])
  })

  it('forgets an artifact deleted on disk, with its comments', () => {
    const doc = agentDocument()
    store.addComment(doc.id, { file: '', anchor: { type: 'file' }, body: 'x' })
    rmSync(join(artifactsDir(), 'plan.md'))
    store.rescan()
    expect(data.agentArtifacts).toEqual([])
    expect(data.comments).toEqual([])
  })

  it('keeps records and comments when its folder has to be created (an old files folder left in place)', () => {
    const doc = agentDocument()
    store.addComment(doc.id, { file: '', anchor: { type: 'file' }, body: 'x' })
    store.dispose()
    // The next launch: the files sit in the old `.vqa` folder, the session reads a new one that does not exist yet.
    files = join(cwd, '.renshi-new', 'sessions', 's1')
    store = new AgentArtifactStore({ cwd: () => cwd, filesDir: () => files, ensureFilesDir: () => mkdirSync(files, { recursive: true }), unsavedDir: join(cwd, 'unsaved'), data, changed: host.changed, created: host.created })
    store.start()
    store.rescan()
    store.turnEnded()
    expect(data.agentArtifacts.map((a) => a.id)).toEqual([doc.id])
    expect(data.comments).toHaveLength(1)
  })

  it("never counts or versions a folder artifact's node_modules or .git", () => {
    write('app/package.json', '{}')
    write('app/README.md', '# App\n')
    write('app/node_modules/x/index.js', 'x')
    write('app/src/node_modules/y.md', 'y')
    write('app/.git/HEAD', 'ref')
    store.start()
    const app = data.agentArtifacts.find((a) => a.path === 'app')!
    expect(app).toMatchObject({ files: 2 })
    write('app/node_modules/x/README.md', '# Not a version\n')
    store.turnEnded()
    expect(store.versions(app.id, 'node_modules/x/README.md')).toEqual([])
    // Only README.md has versions.
    expect(readdirSync(join(files, 'artifact-history', app.id))).toHaveLength(1)
  })

  it('names the top-level entries a set of watch events touched, or all of them when one is unnamed', () => {
    expect(changedEntries(['plan.md', join('suite', 'a.spec.ts'), 'suite', 'suite\\data\\b.csv'])).toEqual(new Set(['plan.md', 'suite']))
    expect(changedEntries(['plan.md', null])).toBe('all')
    expect(changedEntries([])).toEqual(new Set())
  })

  it('walks only the folder artifacts a change names, and still finds new and deleted entries', () => {
    write('a/one.md', '1')
    write('b/one.md', '1')
    store.start()
    write('a/two.md', '2')
    write('b/two.md', '2')
    write('c/one.md', '1')
    store.rescan(['a'])
    const byPath = () => Object.fromEntries(data.agentArtifacts.map((x) => [x.path, x.files]))
    expect(byPath()).toEqual({ a: 2, b: 1, c: 1 })
    store.rescan()
    expect(byPath()).toEqual({ a: 2, b: 2, c: 1 })
  })

  it('prunes, at the next start, the versions of a file gone from its folder artifact', () => {
    store.start()
    write('suite/kept.md', '# Kept\n')
    write('suite/gone.md', '# Gone\n')
    store.turnEnded()
    const suite = data.agentArtifacts.find((a) => a.path === 'suite')!
    expect(store.versions(suite.id, 'gone.md')).toHaveLength(1)
    rmSync(join(artifactsDir(), 'suite', 'gone.md'))
    store.dispose()
    const next = new AgentArtifactStore({
      cwd: () => cwd,
      filesDir: () => files,
      ensureFilesDir: () => mkdirSync(files, { recursive: true }),
      unsavedDir: join(cwd, 'unsaved'),
      data,
      changed: host.changed,
      created: host.created
    })
    next.start()
    expect(readdirSync(join(files, 'artifact-history', suite.id))).toHaveLength(1)
    expect(next.versions(suite.id, 'kept.md')).toHaveLength(1)
    expect(next.versions(suite.id, 'gone.md')).toEqual([])
    next.dispose()
  })

  describe('renaming a file or folder inside a folder artifact', () => {
    /** A folder artifact the agent wrote, settled: two files at its top, one in a sub-folder. */
    function suiteFolder() {
      store.start()
      write('suite/plan.md', '# Plan\n')
      write('suite/cases/login.md', '# Login\n')
      write('suite/cases/data.csv', 'a,b\n')
      store.turnEnded()
      return data.agentArtifacts.find((a) => a.path === 'suite')!
    }
    const at = (rel: string) => join(artifactsDir(), 'suite', rel)

    it('moves the file on disk, with its comments, versions and unsaved copy, as the user’s doing', () => {
      const suite = suiteFolder()
      store.addComment(suite.id, { file: 'plan.md', anchor: { type: 'file' }, body: 'x' })
      store.addComment(suite.id, { file: 'cases/login.md', anchor: { type: 'file' }, body: 'y' })
      store.keepUnsaved(suite.id, 'plan.md', { text: 'typing', base: { text: '# Plan\n', version: '1' } })
      const before = suite.updatedAt
      expect(store.renameEntry(suite.id, 'plan.md', 'checkout.md')).toEqual({ file: 'checkout.md', folder: false })
      expect(existsSync(at('plan.md'))).toBe(false)
      expect(readFileSync(at('checkout.md'), 'utf8')).toBe('# Plan\n')
      expect(data.comments.map((c) => c.file)).toEqual(['checkout.md', 'cases/login.md'])
      expect(store.versions(suite.id, 'checkout.md').map((v) => v.author)).toEqual(['agent'])
      expect(store.versions(suite.id, 'plan.md')).toEqual([])
      expect(store.unsaved().map((u) => u.file)).toEqual(['checkout.md'])
      expect(suite.updatedAt).toBeGreaterThan(before)
      expect(suite).toMatchObject({ updatedBy: 'user' })
      expect(suite.seenAt).toBeGreaterThanOrEqual(suite.updatedAt)
      // The watcher's scan finds nothing of the agent's.
      store.rescan(['suite'])
      expect(suite.writing).toBeFalsy()
      expect(suite.updatedBy).toBe('user')
      vi.advanceTimersByTime(SETTLE_MS)
      expect(store.versions(suite.id, 'checkout.md')).toHaveLength(1)
    })

    it('moves everything under a renamed sub-folder', () => {
      const suite = suiteFolder()
      store.addComment(suite.id, { file: 'cases/login.md', anchor: { type: 'file' }, body: 'y' })
      expect(store.renameEntry(suite.id, 'cases', 'scenarios')).toEqual({ file: 'scenarios', folder: true })
      expect(readFileSync(at('scenarios/login.md'), 'utf8')).toBe('# Login\n')
      expect(existsSync(at('cases'))).toBe(false)
      expect(data.comments.map((c) => c.file)).toEqual(['scenarios/login.md'])
      expect(store.versions(suite.id, 'scenarios/login.md')).toHaveLength(1)
      expect(store.versions(suite.id, 'cases/login.md')).toEqual([])
      expect(store.entries(suite.id).map((e) => e.path)).toEqual(['scenarios', 'scenarios/data.csv', 'scenarios/login.md', 'plan.md'])
      store.rescan(['suite'])
      expect(suite).toMatchObject({ updatedBy: 'user', files: 3 })
      expect(suite.writing).toBeFalsy()
    })

    it('renames a change of case alone', () => {
      const suite = suiteFolder()
      expect(store.renameEntry(suite.id, 'plan.md', 'Plan.md').file).toBe('Plan.md')
      expect(readdirSync(join(artifactsDir(), 'suite')).sort()).toEqual(['Plan.md', 'cases'])
      expect(store.versions(suite.id, 'Plan.md')).toHaveLength(1)
    })

    it('refuses while the agent writes, a gone file, a taken name and one that leaves the folder, changing nothing', () => {
      const suite = suiteFolder()
      write('suite/plan.md', '# Plan 2\n')
      store.rescan(['suite'])
      expect(suite.writing).toBe(true)
      expect(() => store.renameEntry(suite.id, 'plan.md', 'other.md')).toThrow('The agent is writing in this folder.')
      vi.advanceTimersByTime(SETTLE_MS)
      expect(() => store.renameEntry(suite.id, 'missing.md', 'other.md')).toThrow('That file is no longer in the folder.')
      expect(() => store.renameEntry(suite.id, 'plan.md', 'cases')).toThrow('A folder named cases already exists.')
      expect(() => store.renameEntry(suite.id, 'plan.md', '../out.md')).toThrow('A name cannot contain / or \\.')
      expect(() => store.renameEntry(suite.id, '../plan.md', 'out.md')).toThrow('That file is not part of the artifact.')
      expect(() => store.renameEntry(suite.id, 'plan.md', 'plan.md')).toThrow()
      expect(readdirSync(join(artifactsDir(), 'suite')).sort()).toEqual(['cases', 'plan.md'])
    })

    it('refuses the name of a deleted file whose unsaved text is kept, and renaming that file', async () => {
      const suite = suiteFolder()
      const { mtime } = await textOf(suite.id, 'cases/data.csv')
      rmSync(at('cases/data.csv'))
      store.rescan(['suite'])
      expect(store.writeText(suite.id, 'cases/data.csv', 'mine', mtime)).toMatchObject({ conflict: true })
      expect(() => store.renameEntry(suite.id, 'cases/login.md', 'data.csv')).toThrow('A file named data.csv already exists.')
      expect(() => store.renameEntry(suite.id, 'cases/data.csv', 'kept.csv')).toThrow('That file is no longer in the folder.')
    })

    describe('refuses the name of a file deleted earlier, whose data is kept until the next start', () => {
      /** `name` in `cases/`, then deleted on disk once `prepare` gave it something to keep; a rename of login.md onto it. */
      function deleted(name: string, content: string | Buffer, prepare: (id: string) => void) {
        const suite = suiteFolder()
        write(`suite/cases/${name}`, content)
        store.rescan(['suite'])
        vi.advanceTimersByTime(SETTLE_MS)
        prepare(suite.id)
        rmSync(at(`cases/${name}`))
        store.rescan(['suite'])
        vi.advanceTimersByTime(SETTLE_MS)
        expect(() => store.renameEntry(suite.id, 'cases/login.md', name)).toThrow(`A file named ${name} already exists.`)
        expect(existsSync(at('cases/login.md'))).toBe(true)
        return suite
      }
      // A picture has no versions: only what `prepare` adds holds its name.
      const picture = Buffer.from([0x89, 0x50, 0, 1])

      it('its versions', () => {
        const suite = deleted('notes.md', '# Notes\n', () => {})
        expect(store.versions(suite.id, 'cases/notes.md')).toHaveLength(1)
        expect(store.versions(suite.id, 'cases/login.md')).toHaveLength(1)
      })

      it('its comments', () => {
        const suite = deleted('shot.png', picture, (id) => {
          expect(store.versions(id, 'cases/shot.png')).toEqual([])
          store.addComment(id, { file: 'cases/shot.png', anchor: { type: 'file' }, body: 'old' })
        })
        expect(data.comments.filter((c) => c.artifactId === suite.id).map((c) => c.file)).toEqual(['cases/shot.png'])
      })

      it('its unsaved copy', () => {
        deleted('shot.png', picture, (id) => store.keepUnsaved(id, 'cases/shot.png', { text: 'typing', base: { text: '', version: '1' } }))
        expect(store.unsaved().map((u) => u.file)).toEqual(['cases/shot.png'])
      })

      it('a deleted folder’s', () => {
        const suite = suiteFolder()
        write('suite/shots/one.png', picture)
        store.rescan(['suite'])
        vi.advanceTimersByTime(SETTLE_MS)
        store.addComment(suite.id, { file: 'shots/one.png', anchor: { type: 'file' }, body: 'y' })
        rmSync(at('shots'), { recursive: true })
        store.rescan(['suite'])
        vi.advanceTimersByTime(SETTLE_MS)
        expect(() => store.renameEntry(suite.id, 'plan.md', 'shots')).toThrow('A folder named shots already exists.')
        expect(existsSync(at('plan.md'))).toBe(true)
      })
    })

    it('changes nothing when the disk refuses', () => {
      const suite = suiteFolder()
      store.addComment(suite.id, { file: 'cases/login.md', anchor: { type: 'file' }, body: 'y' })
      lock(join(artifactsDir(), 'suite', 'cases'), 0o555)
      const before = suite.updatedAt
      expect(() => store.renameEntry(suite.id, 'cases/login.md', 'signin.md')).toThrow('This file is read-only on disk.')
      expect(existsSync(at('cases/login.md'))).toBe(true)
      expect(data.comments.map((c) => c.file)).toEqual(['cases/login.md'])
      expect(store.versions(suite.id, 'cases/login.md')).toHaveLength(1)
      expect(suite.updatedAt).toBe(before)
    })
  })

  describe('a folder it cannot read or write', () => {
    // Root reads anything: the rights below mean nothing to it.
    const asRoot = process.getuid?.() === 0
    const posix = process.platform !== 'win32' && !asRoot

    it.skipIf(!posix)('keeps a folder artifact, its comments and versions when a folder inside it cannot be read', () => {
      store.start()
      write('suite/README.md', '# Suite\n')
      write('suite/private/secret.md', 'x')
      store.turnEnded()
      const suite = data.agentArtifacts.find((a) => a.path === 'suite')!
      store.addComment(suite.id, { file: 'README.md', anchor: { type: 'file' }, body: 'Check this' })
      const versions = store.versions(suite.id, 'README.md')
      expect(versions).toHaveLength(1)

      lock(join(artifactsDir(), 'suite', 'private'), 0o000)
      write('suite/README.md', '# Suite, again\n')
      expect(() => store.rescan()).not.toThrow()
      expect(() => vi.advanceTimersByTime(SETTLE_MS + 500)).not.toThrow()
      expect(data.agentArtifacts.map((a) => a.id)).toEqual([suite.id])
      expect(data.comments).toHaveLength(1)
      expect(store.versions(suite.id, 'README.md').length).toBeGreaterThanOrEqual(1)
    })

    it.skipIf(!posix)('does not throw when the session folder is read-only, and starts once it can write', () => {
      lock(cwd, 0o555)
      expect(() => store.start()).not.toThrow()
      expect(() => store.rescan()).not.toThrow()
      expect(existsSync(artifactsDir())).toBe(false)

      chmodSync(cwd, 0o755)
      store.rescan()
      expect(existsSync(artifactsDir())).toBe(true)
      write('plan.md', '# Plan\n')
      store.rescan()
      expect(data.agentArtifacts.map((a) => a.path)).toEqual(['plan.md'])
    })

    it.skipIf(!posix)('does not throw when the artifacts folder goes away between two scans, and forgets nothing', () => {
      const doc = agentDocument()
      rmSync(artifactsDir(), { recursive: true, force: true })
      expect(() => vi.advanceTimersByTime(1000)).not.toThrow()
      expect(() => store.turnEnded()).not.toThrow()
      expect(data.agentArtifacts.map((a) => a.id)).toEqual([doc.id])
    })
  })
})
