import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DownloadItem, Event, WebContents } from 'electron'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { nameBesideRecord, sanitizeFilename } from '../../files/main'
import { fileExtension } from '../../files/shared'
import type { AttachablesView } from '../../../main/attachables/kind'
import { CODE_EXTENSIONS, downloadName, type Download } from '../shared'
import { DOWNLOADS_INDEX, downloadsIndex } from './agent-text'

/** A partition's `will-download` listener. */
export type WillDownload = (event: Event, item: DownloadItem, wc: WebContents) => void

/** What a session's downloads need from the session. */
export interface DownloadsHost {
  /** The session's downloads among its other Attachables: the session's ledger, seen through the `download` kind. */
  attachables: DownloadsLedger
  /**
   * Which of the session's browsers the page that started a download belongs to: whether its driver's agent was acting
   * (the download counts as the agent's), that driver, and the page. Undefined: another session's page (identity
   * partitions are shared), left to that session.
   */
  source(wc: WebContents): { browser?: BrowserId; byAgent: boolean; driver?: ChatId; page?: { url: string; title: string } } | undefined
  /** Starts hearing a browser partition's downloads; returns how to stop. */
  listen(partition: string, onWillDownload: WillDownload): () => void
  /** Writes a file of the session's context folder, or removes it (`null`). */
  writeContextFile(name: string, content: string | null): void
  /** A draft session (docs/adr/0009): its context folder would be in the user's project, so downloads.md waits for `placed`. */
  draft(): boolean
}

/**
 * The session's Attachables of kind `download` (the core ledger's view; this feature never sees the others): list, add
 * (a download started: attached to no chat), changed (progress, end, deletion: save and show), and `folder` for a new one
 * (<session files folder>/downloads/<time>-<id>).
 */
export type DownloadsLedger = Pick<AttachablesView<Download>, 'list' | 'add' | 'changed' | 'folder'>

/** The record each download folder holds next to the file. */
const DOWNLOAD_RECORD = 'download.json'

/**
 * Everything a session's browsers download. Each file is saved, without a dialog, in its own folder
 * (`DownloadsHost.folder`) next to a download.json, where the agent can read it, and becomes a `download` Attachable.
 * Listens to each partition the session's browsers use (`watch`); routes by the page that started it, since identity
 * partitions are shared between sessions.
 */
export class SessionDownloads {
  /** Downloads in progress, by id. */
  private live = new Map<string, DownloadItem>()
  /** Called with a download when it starts and when it ends (`wait`). */
  private waiters = new Set<(download: Download) => void>()
  /** The partitions heard, with how to stop. */
  private watched = new Map<string, () => void>()
  /** Called each time a download in progress ends, however (`settled`). */
  private ended = new Set<() => void>()

  /** Downloads the app quit in the middle of become interrupted. */
  constructor(private host: DownloadsHost) {
    for (const download of host.attachables.list()) repairDownload(download)
  }

  /** The session's downloads, oldest first. */
  list(): Download[] {
    return this.host.attachables.list()
  }

  /** One of them; throws for anything else. */
  get(id: string): Download {
    const download = this.list().find((d) => d.id === id)
    if (!download) throw new Error('That download no longer exists.')
    return download
  }

  /** Hears the downloads of a partition one of the session's browsers uses (again: nothing). */
  watch(partition: string) {
    if (!this.watched.has(partition)) this.watched.set(partition, this.host.listen(partition, this.onWillDownload))
  }

  /** Stops hearing a partition none of its browsers uses any more. */
  unwatch(partition: string) {
    this.watched.get(partition)?.()
    this.watched.delete(partition)
  }

  /** Stops a download in progress; it ends as cancelled. */
  cancel(id: string) {
    this.live.get(this.get(id).id)?.cancel()
  }

  /**
   * An Attachable was taken out of the session (a session slice hook, called for every kind; the folder is the
   * session's to remove): a download that runs stops, and downloads.md is written without it.
   */
  deleted(attachable: { kind: string; id: string }) {
    if (attachable.kind !== 'download') return
    this.live.get(attachable.id)?.cancel()
    this.writeIndex()
  }

  /**
   * The download a chat's action just started, once it finished: of the downloads from the browsers that chat drives,
   * the newest one (whose name contains `name`, when given) still in progress or started in the last 10 s, else the
   * next one to start. Resolves with it still in progress when `timeoutMs` runs out first, or null when none started.
   */
  wait(chatId: ChatId, name: string | undefined, timeoutMs: number, signal: AbortSignal): Promise<Download | null> {
    const matches = (d: Download) => d.capturedIn === chatId && (!name || downloadName(d).toLowerCase().includes(name.toLowerCase()))
    let watched = this.list()
      .filter((d) => matches(d) && (d.state === 'progressing' || Date.now() - d.createdAt < 10_000))
      .at(-1)
    if (watched && watched.state !== 'progressing') return Promise.resolve(watched)
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer)
        this.waiters.delete(waiter)
        signal.removeEventListener('abort', finish)
        resolve(watched ?? null)
      }
      const waiter = (d: Download) => {
        if (!watched && matches(d)) watched = d
        if (d === watched && d.state !== 'progressing') finish()
      }
      const timer = setTimeout(finish, timeoutMs)
      this.waiters.add(waiter)
      signal.addEventListener('abort', finish)
    })
  }

  /** Once no download is in progress: a draft's first message waits for them before its staged files are copied. */
  settled(): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (this.live.size) return
        this.ended.delete(check)
        resolve()
      }
      this.ended.add(check)
      check()
    })
  }

  /** The draft is its session now (a session slice hook): downloads.md is written in its context folder. */
  placed() {
    if (this.list().length) this.writeIndex()
  }

  /** Cancels what runs and stops hearing every partition. */
  dispose() {
    for (const item of this.live.values()) item.cancel()
    this.live.clear()
    for (const end of [...this.ended]) end()
    this.waiters.clear()
    for (const partition of [...this.watched.keys()]) this.unwatch(partition)
  }

  private readonly onWillDownload: WillDownload = (_event, item, wc) => this.start(item, wc)

  private start(item: DownloadItem, wc: WebContents) {
    const source = this.host.source(wc)
    if (!source) return
    const id = randomUUID()
    const createdAt = Date.now()
    const name = nameBesideRecord(sanitizeFilename(item.getFilename()), DOWNLOAD_RECORD)
    const file = downloadFileName(name)
    const dir = this.host.attachables.folder('download', id, createdAt)
    // Must happen synchronously in the event: no save dialog, ever.
    item.setSavePath(join(dir, file))
    const download: Download = {
      kind: 'download',
      id,
      dir,
      createdAt,
      file,
      ...(file !== name && { name }),
      mimeType: item.getMimeType(),
      totalBytes: item.getTotalBytes(),
      receivedBytes: 0,
      state: 'progressing',
      url: item.getURL(),
      page: source.page ?? { url: item.getURLChain()[0] ?? item.getURL(), title: '' },
      byAgent: source.byAgent,
      capturedIn: source.driver,
      ...(source.browser && { browser: source.browser })
    }
    this.live.set(id, item)
    this.host.attachables.add(download)
    this.changed(download)
    this.notify(download)

    let timer: NodeJS.Timeout | null = null
    item.on('updated', () => {
      download.receivedBytes = item.getReceivedBytes()
      download.totalBytes = item.getTotalBytes()
      timer ??= setTimeout(() => {
        timer = null
        if (download.state === 'progressing') this.changed(download)
      }, 300)
    })
    item.once('done', (_e, state) => {
      if (timer) clearTimeout(timer)
      this.live.delete(id)
      for (const end of [...this.ended]) end()
      download.receivedBytes = item.getReceivedBytes()
      download.totalBytes = item.getTotalBytes() || download.receivedBytes
      download.finishedAt = Date.now()
      download.state = state
      if (state === 'interrupted') download.error ??= 'The download was interrupted.'
      // Deleted while it was downloading: nothing left to update.
      if (!existsSync(dir)) return
      writeFileSync(join(dir, DOWNLOAD_RECORD), JSON.stringify(download, null, 2))
      this.changed(download)
      this.notify(download)
    })
  }

  /** Rewrites downloads.md and tells the session, unless the download was deleted meanwhile. */
  private changed(download: Download) {
    if (!this.list().includes(download)) return
    this.writeIndex()
    this.host.attachables.changed()
  }

  private writeIndex() {
    if (this.host.draft()) return
    const downloads = this.list()
    this.host.writeContextFile(DOWNLOADS_INDEX, downloads.length ? downloadsIndex(downloads) : null)
  }

  private notify(download: Download) {
    for (const waiter of [...this.waiters]) waiter(download)
  }
}

/**
 * The name a download is stored under: its own, with `.download` added when its extension is code. Downloads land in
 * the working folder, where a Playwright config without `testDir` (or Jest, Vitest) would load and run `x.spec.js`.
 */
export function downloadFileName(name: string): string {
  return CODE_EXTENSIONS.has(fileExtension(name)) ? `${name}.download` : name
}

/** A download the app quit in the middle of: failed, and its partial file gone. */
function repairDownload(download: Download) {
  if (download.state !== 'progressing') return
  download.state = 'interrupted'
  download.error = 'The app quit while this file was downloading.'
  try {
    for (const name of readdirSync(download.dir)) if (name.endsWith('.crdownload')) rmSync(join(download.dir, name), { force: true })
  } catch {
    /* folder gone */
  }
}
