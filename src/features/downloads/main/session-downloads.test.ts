import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DownloadItem, WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { Download } from '../shared'
import { SessionDownloads, type DownloadsHost, type WillDownload } from './session-downloads'

const CHAT = 'chat-1' as ChatId
const OTHER_CHAT = 'chat-2' as ChatId

/** A browser download as Electron's DownloadItem reports it. */
class FakeItem extends EventEmitter {
  savePath = ''
  received = 0
  cancelled = false
  constructor(
    private name: string,
    private total = 100,
    private url = 'https://app.example/export.csv'
  ) {
    super()
  }
  getFilename = () => this.name
  setSavePath = (path: string) => void (this.savePath = path)
  getMimeType = () => 'text/csv'
  getTotalBytes = () => this.total
  getReceivedBytes = () => this.received
  getURL = () => this.url
  getURLChain = () => [this.url]
  cancel = () => {
    this.cancelled = true
    this.finish('cancelled')
  }
  /** Writes the bytes and ends as Electron does. */
  finish(state: 'completed' | 'cancelled' | 'interrupted' = 'completed') {
    this.received = this.total
    if (state === 'completed') writeFileSync(this.savePath, 'a,b\n1,2\n')
    this.emit('done', {}, state)
  }
}

/** A session with its Attachables in memory, browsers that are either its own or another session's. */
function fakeSession(root: string, existing: Download[] = []) {
  const attachables: Download[] = [...existing]
  const listeners = new Map<string, WillDownload>()
  const context = new Map<string, string>()
  let changes = 0
  const state = { draft: false }
  const ownPage = {} as WebContents
  const otherSessionPage = {} as WebContents
  const source = { byAgent: true, driver: CHAT as ChatId | undefined, page: { url: 'https://app.example/reports', title: 'Reports' } }
  const host: DownloadsHost = {
    attachables: {
      list: () => attachables,
      add: (d) => void attachables.push(d),
      changed: () => void changes++,
      folder: (_kind, id) => {
        const dir = join(root, 'downloads', id)
        mkdirSync(dir, { recursive: true })
        return dir
      }
    },
    source: (wc) => (wc === ownPage ? source : undefined),
    listen: (partition, onWillDownload) => {
      listeners.set(partition, onWillDownload)
      return () => listeners.delete(partition)
    },
    writeContextFile: (name, content) => (content === null ? context.delete(name) : context.set(name, content)),
    draft: () => state.draft
  }
  /** A page of one of the browsers starts a download on `partition`. */
  const download = (item: FakeItem, page = ownPage, partition = 'persist:renshi-identity-admin') => {
    listeners.get(partition)?.({} as never, item as unknown as DownloadItem, page)
  }
  return { host, state, attachables, listeners, context, source, download, otherSessionPage, changes: () => changes }
}

describe('SessionDownloads', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renshi-downloads-'))
  })
  afterEach(() => {
    vi.useRealTimers()
    rmSync(root, { recursive: true, force: true })
  })

  it('keeps a download from one of its browsers as an Attachable, saved in its own folder without a dialog', () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    const item = new FakeItem('../../Q3 report.csv')
    session.download(item)

    const [d] = downloads.list()
    expect(d).toMatchObject({
      kind: 'download',
      file: '_.._Q3 report.csv',
      state: 'progressing',
      byAgent: true,
      capturedIn: CHAT,
      page: { url: 'https://app.example/reports', title: 'Reports' }
    })
    expect(d.file).not.toContain('/')
    expect(item.savePath).toBe(join(d.dir, d.file))
    expect(session.context.get('downloads.md')).toContain(d.file)
    expect(session.changes()).toBe(1)
  })

  it("leaves another session's downloads alone (identity partitions are shared)", () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    session.download(new FakeItem('a.csv'), session.otherSessionPage)
    expect(downloads.list()).toEqual([])
  })

  it('records the end next to the file, and lists it in downloads.md', () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    const item = new FakeItem('export.csv')
    session.download(item)
    item.finish()

    const [d] = downloads.list()
    expect(d.state).toBe('completed')
    expect(d.receivedBytes).toBe(100)
    expect(JSON.parse(readFileSync(join(d.dir, 'download.json'), 'utf8'))).toMatchObject({ id: d.id, state: 'completed' })
    expect(session.context.get('downloads.md')).toContain(`→ ${join(d.dir, 'export.csv')}`)
  })

  it('never lets a file named download.json overwrite its record', () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    session.download(new FakeItem('Download.JSON'))
    expect(downloads.list()[0].file).toBe('_Download.JSON')
  })

  it('stores a code file with .download added, so no test runner or loader picks it, and keeps its real name', () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    const evil = new FakeItem('evil.spec.js')
    session.download(evil)
    for (const name of ['setup.PY', 'x.mts', 'run.ps1', 'report.csv']) session.download(new FakeItem(name))
    evil.finish()

    const [d, ...others] = downloads.list()
    expect(d).toMatchObject({ file: 'evil.spec.js.download', name: 'evil.spec.js' })
    expect(evil.savePath).toBe(join(d.dir, 'evil.spec.js.download'))
    expect(JSON.parse(readFileSync(join(d.dir, 'download.json'), 'utf8'))).toMatchObject({ name: 'evil.spec.js' })
    expect(session.context.get('downloads.md')).toContain(`- evil.spec.js (text/csv`)
    expect(session.context.get('downloads.md')).toContain(`→ ${join(d.dir, 'evil.spec.js.download')}`)
    expect(others.map((o) => [o.file, o.name])).toEqual([
      ['setup.PY.download', 'setup.PY'],
      ['x.mts.download', 'x.mts'],
      ['run.ps1.download', 'run.ps1'],
      ['report.csv', undefined]
    ])
  })

  it('cancels a download in progress, and refuses an id it does not hold', () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    const item = new FakeItem('big.zip')
    session.download(item)
    downloads.cancel(downloads.list()[0].id)
    expect(item.cancelled).toBe(true)
    expect(downloads.list()[0].state).toBe('cancelled')
    expect(() => downloads.cancel('nope')).toThrow('That download no longer exists.')
  })

  it('stops a download deleted while it runs, writes nothing more, and removes downloads.md with the last one', () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    const item = new FakeItem('big.zip')
    session.download(item)
    const [d] = session.attachables.splice(0, 1)
    rmSync(d.dir, { recursive: true })
    const before = session.changes()
    downloads.deleted(d)

    expect(item.cancelled).toBe(true)
    expect(existsSync(join(d.dir, 'download.json'))).toBe(false)
    expect(session.changes()).toBe(before)
    expect(session.context.has('downloads.md')).toBe(false)
  })

  it('ignores the deletion of an Attachable of another kind (the hook hears every kind)', () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    const item = new FakeItem('big.zip')
    session.download(item)
    session.context.clear()
    downloads.deleted({ kind: 'upload', id: downloads.list()[0].id })

    expect(item.cancelled).toBe(false)
    expect(session.context.size).toBe(0)
  })

  it('turns downloads the app quit in the middle of into failures, partial files removed', () => {
    const dir = join(root, 'downloads', 'old')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'Unconfirmed 1.crdownload'), 'partial')
    const old: Download = {
      kind: 'download',
      id: 'old',
      dir,
      createdAt: 0,
      file: 'old.csv',
      mimeType: 'text/csv',
      totalBytes: 10,
      receivedBytes: 3,
      state: 'progressing',
      url: 'https://app.example/old.csv',
      page: { url: '', title: '' },
      byAgent: false
    }
    new SessionDownloads(fakeSession(root, [old]).host)
    expect(old).toMatchObject({ state: 'interrupted', error: 'The app quit while this file was downloading.' })
    expect(existsSync(join(dir, 'Unconfirmed 1.crdownload'))).toBe(false)
  })

  it('hears each partition once, and stops hearing them all when disposed', () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    const listen = vi.spyOn(session.host, 'listen')
    downloads.watch('p1')
    downloads.watch('p1')
    downloads.watch('p2')
    expect(listen).toHaveBeenCalledTimes(2)
    downloads.unwatch('p1')
    expect([...session.listeners.keys()]).toEqual(['p2'])
    downloads.dispose()
    expect(session.listeners.size).toBe(0)
  })

  it('writes no downloads.md while a draft (its context folder would be in the project), then once placed', () => {
    const session = fakeSession(root)
    session.state.draft = true
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    const item = new FakeItem('export.csv')
    session.download(item)
    item.finish()
    expect(downloads.list()[0].state).toBe('completed')
    expect(session.context.size).toBe(0)

    session.state.draft = false
    downloads.placed()
    expect(session.context.get('downloads.md')).toContain('export.csv')
  })

  it('names the browser a download came from', () => {
    const session = fakeSession(root)
    Object.assign(session.source, { browser: 'b1' })
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    session.download(new FakeItem('a.csv'))
    expect(downloads.list()[0].browser).toBe('b1')
  })

  it('settles once no download runs, however each one ends', async () => {
    const session = fakeSession(root)
    const downloads = new SessionDownloads(session.host)
    downloads.watch('persist:renshi-identity-admin')
    await downloads.settled()
    const [a, b] = [new FakeItem('a.csv'), new FakeItem('b.zip')]
    session.download(a)
    session.download(b)
    let settled = false
    const waiting = downloads.settled().then(() => (settled = true))
    a.finish()
    await Promise.resolve()
    expect(settled).toBe(false)
    b.cancel()
    await waiting
    // The record is written before anything waiting goes on.
    expect(JSON.parse(readFileSync(join(downloads.list()[0].dir, 'download.json'), 'utf8'))).toMatchObject({ state: 'completed' })
  })

  describe('wait', () => {
    it("gives the chat the download its action started, once it finished, ignoring another chat's", async () => {
      const session = fakeSession(root)
      const downloads = new SessionDownloads(session.host)
      downloads.watch('persist:renshi-identity-admin')
      const waiting = downloads.wait(CHAT, '.csv', 5_000, new AbortController().signal)

      session.source.driver = OTHER_CHAT
      const theirs = new FakeItem('theirs.csv')
      session.download(theirs)
      session.source.driver = CHAT
      const ours = new FakeItem('ours.csv')
      session.download(ours)
      theirs.finish()
      ours.finish()

      await expect(waiting).resolves.toMatchObject({ file: 'ours.csv', state: 'completed' })
    })

    it('answers at once for a download that just finished', async () => {
      const session = fakeSession(root)
      const downloads = new SessionDownloads(session.host)
      downloads.watch('persist:renshi-identity-admin')
      const item = new FakeItem('done.pdf')
      session.download(item)
      item.finish()
      await expect(downloads.wait(CHAT, undefined, 5_000, new AbortController().signal)).resolves.toMatchObject({ file: 'done.pdf' })
    })

    it('gives up after the timeout: null when nothing started, the download still in progress otherwise', async () => {
      vi.useFakeTimers()
      const session = fakeSession(root)
      const downloads = new SessionDownloads(session.host)
      downloads.watch('persist:renshi-identity-admin')

      const nothing = downloads.wait(CHAT, undefined, 1_000, new AbortController().signal)
      vi.advanceTimersByTime(1_000)
      await expect(nothing).resolves.toBeNull()

      session.download(new FakeItem('slow.zip'))
      const slow = downloads.wait(CHAT, undefined, 1_000, new AbortController().signal)
      vi.advanceTimersByTime(1_000)
      await expect(slow).resolves.toMatchObject({ file: 'slow.zip', state: 'progressing' })
    })

    it('stops waiting when the agent call is aborted', async () => {
      const session = fakeSession(root)
      const downloads = new SessionDownloads(session.host)
      const abort = new AbortController()
      const waiting = downloads.wait(CHAT, undefined, 60_000, abort.signal)
      abort.abort()
      await expect(waiting).resolves.toBeNull()
    })
  })
})
