import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeFileSync, type Dirent, type FSWatcher } from 'node:fs'
import { open } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { containedPath, isInside, isRecord, readJson, realTarget, writeJsonAtomic } from '../../../main/platform'
import { CommentThreads, UnsavedFiles, MAX_ENTRIES, MAX_FILE, addMedia, firstPart, folderEntries, isBinary, isUtf8, type WebGet } from '../../files/main'
import type { AddedMedia, MediaToAdd, UnsavedEdits } from '../../files/shared'
import { mediaKind } from '../../../shared/core/media'
import { entryNameError, entrySiblings } from '../shared/entry-name'
import type {
  AgentArtifact,
  AgentArtifactType,
  ArtifactComment,
  ArtifactEntry,
  ArtifactFile,
  ArtifactVersion,
  ArtifactWriteResult,
  UnsavedArtifactEdits
} from '../shared'
import { TopLevel, headingIn, isMarkdown, readStart } from './top-level'

/**
 * The agent's artifacts: what it writes in <session files folder>/artifacts/ for the user to
 * read, edit and comment. Each top-level `.md` file is a document, each other top-level file a file
 * (`top-level.ts` says which are left out), each top-level folder a folder artifact (any files, any
 * depth). The agent writes them with its own file tools; this watches the folder, keeps their
 * metadata, the user's comments and the versions of their text files in
 * <session files folder>/artifact-history/ (outside the watched folder).
 */

/** The agent's changes count as one while it keeps writing; the document is read-only meanwhile. */
export const SETTLE_MS = 2000
/** Versions kept per file. */
export const MAX_VERSIONS = 50
/** The user's saves within this time of their last version replace it rather than add one. */
export const USER_VERSION_WINDOW = 5 * 60_000
/** What a version of text the user typed and could not save is called. */
const UNSAVED = 'Your unsaved edits'
/** How long what was deleted on disk can come back with text typed in it meanwhile (the window hears of it after the scan). */
export const GONE_MS = 60_000

/**
 * What the session keeps of its agent artifacts (saved with the session): the session file's own object, whose two
 * arrays this store changes in place or replaces (a deletion filters them), never a copy.
 */
export interface AgentArtifactData {
  agentArtifacts: AgentArtifact[]
  comments: ArtifactComment[]
}

/** What the store needs from its session. */
export interface AgentArtifactStoreHost {
  /** The folder the session works in (nothing is watched while it is missing). */
  cwd(): string
  /** The session's files folder (sessions/briefing.ts `filesDir`): artifacts in its artifacts/, history in artifact-history/. */
  filesDir(): string
  /** Creates the files folder, git-ignoring itself like the other artifacts (main/sessions/files.ts `ensureFilesDir`). */
  ensureFilesDir(): void
  readonly data: AgentArtifactData
  /** The folder of the copies of unsaved edits (`UnsavedFiles`), outside the project. */
  readonly unsavedDir: string
  /** Something changed: save and tell the renderer. */
  changed(): void
  /** The agent wrote a new artifact (telemetry `artifact_created`). */
  created(kind: AgentArtifactType): void
}

/** versions.json of one file. */
interface VersionIndex {
  file: string
  versions: ArtifactVersion[]
}

export class AgentArtifactStore {
  private watcher: FSWatcher | null = null
  private scanTimer: NodeJS.Timeout | null = null
  /** The top-level entries the watch events since the last scan named ('all': one was unnamed). */
  private pending: Set<string> | 'all' = new Set()
  private settleTimer: NodeJS.Timeout | null = null
  /** mtime of each file the last scan saw, by absolute path: what changed since. */
  private mtimes = new Map<string, number>()
  /** mtimes of the files the user saved through the app, so the watcher does not take them for the agent's. */
  private ownWrites = new Map<string, number>()
  /** Files and folders the user is adding right now: theirs, whatever their mtime, until they are recorded. */
  private adding = new Set<string>()
  /** The media the user added beside the documents at the top, by name, with its mtime then: off the list, shown by a document or not. */
  private addedMedia = new Map<string, number>()
  private disposed = false
  /** Files the agent changed since its writing last settled (pictures, videos and sounds left out): the text ones are versioned. */
  private agentChanged = new Set<string>()
  /** Titles and descriptions the agent gave before writing the file, by path relative to the root. */
  private pendingMeta = new Map<string, { title?: string; description?: string }>()

  private topLevel = new TopLevel()
  /** Copies of the user's edits that are not saved, by `<artifact id>/<file>`. */
  private copies: UnsavedFiles
  /** Artifacts just forgotten, their versions still on disk until the timer ends: `keepFor` takes one back. */
  private leaving = new Map<string, { artifact: AgentArtifact; comments: ArtifactComment[]; timer: NodeJS.Timeout }>()
  /** What happens to the comments once they exist: edits, replies, resolving, sending. */
  readonly threads: CommentThreads<ArtifactComment>

  constructor(private host: AgentArtifactStoreHost) {
    this.copies = new UnsavedFiles(host.unsavedDir)
    this.threads = new CommentThreads({
      list: () => host.data.comments,
      replace: (comments) => (host.data.comments = comments),
      changed: () => host.changed()
    })
  }

  get root(): string {
    return join(this.host.filesDir(), 'artifacts')
  }

  private get historyRoot(): string {
    return join(this.host.filesDir(), 'artifact-history')
  }

  get list(): AgentArtifact[] {
    return this.host.data.agentArtifacts
  }

  get comments(): ArtifactComment[] {
    return this.host.data.comments
  }

  /** The last start failed and was logged: the next failures stay quiet until one succeeds. */
  private startFailed = false
  /** The folder had to be created while records existed: scans never forget an artifact (`start`). */
  private keepMissing = false

  /**
   * Creates the folder and starts watching it. Safe to call again. A folder it cannot write (a read-only copy) leaves
   * it unstarted, the records from the session file still shown: the next `rescan` tries again.
   */
  start() {
    if (this.watcher || !existsSync(this.host.cwd())) return
    const existed = existsSync(this.root)
    try {
      // The files folder ignores itself in git, like the other artifacts.
      this.host.ensureFilesDir()
      mkdirSync(this.root, { recursive: true })
    } catch (err) {
      if (!this.startFailed) console.error('Agent artifacts: cannot create the folder', err)
      this.startFailed = true
      return
    }
    this.startFailed = false
    // Records but no folder: the files are elsewhere for now (a files folder that has not moved to its new name yet,
    // a drive not mounted), not deleted. Kept, with their comments and versions, until a later start finds them.
    if (!existed && this.list.length) {
      this.keepMissing = true
      console.warn('Agent artifacts: the folder was missing, its artifacts are kept until it comes back')
    }
    this.scan(true)
    if (!this.keepMissing) this.pruneHistory()
    try {
      // Dependencies and git data stay out of the watch (on Linux, one inotify watch per folder) as out of the scans.
      this.watcher = watch(this.root, { recursive: true, ignore: (name: string) => SKIPPED_PATH.test(name) }, (_event, name) =>
        this.scheduleScan(name)
      )
      this.watcher.on('error', () => this.stopWatching())
    } catch {
      // Without events, the scans at the end of each turn still catch changes.
    }
  }

  private stopWatching() {
    this.watcher?.close()
    this.watcher = null
  }

  dispose() {
    this.disposed = true
    this.stopWatching()
    if (this.scanTimer) clearTimeout(this.scanTimer)
    if (this.settleTimer) clearTimeout(this.settleTimer)
    for (const [id, { timer }] of this.leaving) {
      clearTimeout(timer)
      this.dropVersions(id)
    }
  }

  private scheduleScan(name: string | null) {
    const named = changedEntries([name])
    this.pending = named === 'all' || this.pending === 'all' ? 'all' : new Set([...this.pending, ...named])
    if (this.scanTimer) return
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null
      const only = this.pending
      this.pending = new Set()
      this.scan(false, only === 'all' ? undefined : only)
    }, 200)
  }

  /**
   * Looks at the folder again, e.g. when the agent's turn ends; with `only`, walks just those top-level entries (new
   * and deleted ones are still found).
   */
  rescan(only?: Iterable<string>) {
    this.start()
    this.scan(false, only && new Set(only))
  }

  // ---- scanning --------------------------------------------------------------

  /**
   * Never throws (it also runs from timers): what cannot be read is left as it was. An unreadable folder is never taken
   * for a deleted one, since forgetting an artifact loses its comments and versions for good.
   */
  private scan(initial = false, only?: Set<string>) {
    try {
      this.scanEntries(initial, only)
    } catch (err) {
      console.error('Agent artifacts: scan failed', err)
    }
  }

  private scanEntries(initial: boolean, only?: Set<string>) {
    if (!existsSync(this.root)) return
    let changed = false
    let agentWrote = false
    const seen = new Set<string>()
    let entries
    try {
      entries = readdirSync(this.root, { withFileTypes: true })
    } catch {
      return
    }
    const listed = new Set(this.topLevel.listed(this.root, entries.filter((e) => e.isFile() && !this.isAddedMedia(e.name)).map((e) => e.name)))
    for (const entry of entries) {
      const type = typeOf(entry, listed)
      if (!type) continue
      // Seen before anything that can fail: an entry that cannot be read this round is skipped, not forgotten.
      seen.add(entry.name)
      // A known entry no change named is left as the last scan saw it.
      if (only && !only.has(entry.name) && this.list.some((a) => a.path === entry.name && a.type === type)) continue
      const abs = join(this.root, entry.name)
      const read = readEntry(abs, type)
      if (!read) continue
      const { files, complete } = read
      const updatedAt = Math.max(0, ...files.map((f) => f.mtime), read.mtime)

      // Which files changed since the last scan, and whether the agent did it.
      let byAgent = false
      // The folder itself changes as one is made in it.
      let byUser = [...this.adding].some((path) => isInside(abs, path))
      for (const f of files) {
        const before = this.mtimes.get(f.abs)
        this.mtimes.set(f.abs, f.mtime)
        if (before === f.mtime) continue
        if (this.adding.has(f.abs) || this.ownWrites.get(f.abs) === f.mtime) byUser = true
        else if (!initial || before === undefined) {
          byAgent = true
          // Found at a start: only documents, whose versions are read at every one. A save keeps what it replaces anyway.
          if (isMarkdown(f.abs) || (!initial && !mediaKind(f.abs))) this.agentChanged.add(f.abs)
        }
      }

      // Deleted a moment ago and written again: still the same one, with its versions and comments.
      const back = [...this.leaving.values()].find((l) => l.artifact.path === entry.name && l.artifact.type === type)
      if (back && !this.list.some((a) => a.path === entry.name)) this.keepFor(back.artifact.id)
      let artifact = this.list.find((a) => a.path === entry.name)
      if (!artifact) {
        const meta = this.pendingMeta.get(entry.name)
        this.pendingMeta.delete(entry.name)
        artifact = {
          id: randomUUID(),
          path: entry.name,
          type,
          title: '',
          customTitle: meta?.title,
          description: meta?.description,
          createdAt: Date.now(),
          updatedAt,
          updatedBy: 'agent',
          writing: !initial || undefined
        }
        this.list.push(artifact)
        if (!initial) {
          agentWrote = true
          this.host.created(type)
        }
        changed = true
      }
      if (artifact.type !== type) artifact.type = type
      if (artifact.gone) {
        delete artifact.gone
        changed = true
      }
      if (updatedAt > artifact.updatedAt || artifact.title === '') {
        if (updatedAt > artifact.updatedAt) {
          artifact.updatedAt = updatedAt
          if (byAgent) {
            artifact.updatedBy = 'agent'
            if (!initial) {
              artifact.writing = true
              agentWrote = true
            }
          } else if (byUser) artifact.updatedBy = 'user'
        }
        artifact.title = artifact.customTitle || derivedTitle(abs, type)
        changed = true
      }
      if (type === 'folder' && complete && artifact.files !== files.length) {
        artifact.files = files.length
        changed = true
      }
    }
    // Deleted on disk: so are its comments and versions, unless they hold text of the user's that was never saved (or the
    // whole folder was missing at the start).
    for (const missing of this.keepMissing ? [] : this.list.filter((a) => !seen.has(a.path))) {
      if (missing.gone && !initial) continue
      if (this.holdsEdits(missing.id)) {
        missing.gone = true
        missing.writing = false
      } else this.letGo(missing)
      changed = true
    }
    if (initial) for (const a of this.list) if (a.writing) a.writing = false
    if (agentWrote) this.scheduleSettle()
    else if (initial) this.snapshotAgentChanges()
    if (changed) this.host.changed()
  }

  /** The agent stopped writing for a moment: documents become editable and its changes are versioned. */
  private scheduleSettle() {
    if (this.settleTimer) clearTimeout(this.settleTimer)
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null
      this.settle()
    }, SETTLE_MS)
  }

  private settle() {
    this.snapshotAgentChanges()
    let changed = false
    for (const a of this.list) {
      if (!a.writing) continue
      a.writing = false
      changed = true
    }
    if (changed) this.host.changed()
  }

  /** The turn ended: nothing is being written any more. */
  turnEnded() {
    this.start()
    this.scan()
    if (this.settleTimer) clearTimeout(this.settleTimer)
    this.settleTimer = null
    this.settle()
  }

  private snapshotAgentChanges() {
    for (const abs of this.agentChanged) {
      const artifact = this.owning(abs)
      if (!artifact || !existsSync(abs)) continue
      try {
        const text = editableText(abs)
        if (text !== undefined) this.addVersion(artifact, this.fileOf(artifact, abs), text, 'agent')
      } catch (err) {
        // Gone or locked since the check: this version is missed, the next write is versioned.
        console.error('Agent artifacts: cannot version', abs, err)
      }
    }
    this.agentChanged.clear()
  }

  /** The artifact a file belongs to. */
  private owning(abs: string): AgentArtifact | undefined {
    const rel = relative(this.root, abs)
    const top = rel.split(sep)[0]
    return this.list.find((a) => a.path === top)
  }

  /** A file's path inside its artifact ("" for a file at the top). */
  private fileOf(artifact: AgentArtifact, abs: string): string {
    return artifact.type !== 'folder' ? '' : relative(join(this.root, artifact.path), abs).split(sep).join('/')
  }

  // ---- lookups ---------------------------------------------------------------

  find(artifactId: string): AgentArtifact {
    const artifact = this.list.find((a) => a.id === artifactId)
    if (!artifact) throw new Error('That artifact no longer exists.')
    return artifact
  }

  /** Absolute path of the artifact. */
  pathOf(artifact: AgentArtifact): string {
    return join(this.root, artifact.path)
  }

  /** The folder files of an artifact are served from (the artifacts folder for a document or file). */
  folderOf(artifactId: string): string {
    const artifact = this.find(artifactId)
    return artifact.type === 'folder' ? this.pathOf(artifact) : this.root
  }

  /** Absolute path of a file of the artifact, refusing anything outside it (symlinks included). */
  resolveFile(artifact: AgentArtifact, file: string): string {
    const base = this.pathOf(artifact)
    if (artifact.type !== 'folder') {
      if (file) throw new Error('Only a folder artifact has files inside it.')
      return base
    }
    const path = containedPath(base, file, { real: true, allowRoot: true })
    if (!path) throw new Error('That file is not part of the artifact.')
    return path
  }

  entries(artifactId: string): ArtifactEntry[] {
    const artifact = this.find(artifactId)
    if (artifact.type !== 'folder') return []
    const entries: ArtifactEntry[] = folderEntries(this.pathOf(artifact))
    // A deleted file's version history opens from its row.
    for (const { file, versions } of this.histories(artifact.id)) {
      if (versions.some(isUnsaved) && !entries.some((e) => e.path === file)) entries.push({ path: file, type: 'file', size: 0, updatedAt: versions.at(-1)!.at, gone: true })
    }
    return entries
  }

  async read(artifactId: string, file: string): Promise<ArtifactFile> {
    const path = this.resolveFile(this.find(artifactId), file)
    const info = statSync(path, { throwIfNoEntry: false })
    if (!info) return { kind: 'missing' }
    if (!info.isFile()) throw new Error('That is not a file.')
    // In one go up to the limit, so `mtime` is the text's: the agent may write between two awaits.
    if (info.size <= MAX_FILE) return readSmall(path)
    const handle = await open(path, 'r')
    try {
      const text = await firstPart(handle)
      const { mtimeMs: mtime, size } = info
      return text === undefined ? { kind: 'binary', mtime, size } : { kind: 'too-large', mtime, size, text }
    } finally {
      await handle.close()
    }
  }

  // ---- the user's changes ----------------------------------------------------

  /**
   * Saves the user's edit of a text file. When the file changed since `baseMtime` (the agent wrote or deleted it), it
   * is left as the agent left it and the user's text is kept as a version instead. 0 is a deleted file's. What a save
   * replaces is always in the versions.
   */
  writeText(artifactId: string, file: string, text: string, baseMtime: number): ArtifactWriteResult {
    return this.save(this.keepFor(artifactId), file, text, baseMtime)
  }

  /** `separate`: what the file held stays a version of its own, whoever wrote it. */
  private save(artifact: AgentArtifact, file: string, text: string, baseMtime: number, separate = false): ArtifactWriteResult {
    // First of all: text that cannot be saved is kept whatever became of the file (binary, too large, gone).
    const keep = (mtime: number) => {
      this.addVersion(artifact, file, text, 'user', UNSAVED, true)
      this.host.changed()
      return { mtime, conflict: true }
    }
    const path = this.resolveFile(artifact, file)
    const disk = existsSync(path) ? readSmall(path) : null
    const current = disk?.mtime ?? 0
    if (current !== baseMtime) return disk?.kind === 'text' && disk.text === text ? { mtime: current } : keep(current)
    if (disk && (disk.kind !== 'text' || disk.readOnly)) throw new Error('This file is not edited in the app: it is too large, or not UTF-8 text.')
    if (disk) this.addVersion(artifact, file, disk.text, 'agent', undefined, true)
    try {
      if (!disk) mkdirSync(join(path, '..'), { recursive: true })
      writeFileSync(path, text)
    } catch (err) {
      throw new Error(notSaved(err), { cause: err })
    }
    const mtime = statSync(path).mtimeMs
    this.ownWrites.set(path, mtime)
    this.mtimes.set(path, mtime)
    this.addVersion(artifact, file, text, 'user', undefined, separate)
    delete artifact.gone
    artifact.updatedAt = Math.max(artifact.updatedAt, mtime)
    artifact.updatedBy = 'user'
    artifact.seenAt = Date.now()
    if (artifact.type === 'document' && !artifact.customTitle) artifact.title = derivedTitle(path, 'document')
    this.host.changed()
    return { mtime }
  }

  /**
   * Puts a picture, video or sound where a document of the artifact can show it: right beside one at the top, in `media/`
   * beside a folder's, unless it is in there already. What is added is the user's: it never makes the artifact `writing`
   * or the agent's, nor comes up as a new artifact.
   */
  async addMedia(artifactId: string, file: string, media: MediaToAdd, get: WebGet): Promise<AddedMedia> {
    // Started, so what is there before is not taken for new; never made again for this.
    if (existsSync(this.root)) this.start()
    const artifact = this.find(artifactId)
    const root = this.folderOf(artifactId)
    const document = relative(root, this.resolveFile(artifact, file)).split(sep).join('/')
    const { src } = await addMedia(
      {
        root,
        document,
        into: artifact.type === 'folder' ? 'media' : '',
        check: () => {
          if (this.disposed) throw new Error('This session is closed.')
          this.find(artifactId)
        },
        isProtected: (_path, real) => GIT_PATH.test(relative(realTarget(root) ?? root, real)),
        making: (path) => this.addingMedia(artifact, path)
      },
      media,
      get
    )
    return { src }
  }

  /** The user is adding a file, or the folder for it, at `path`; call back once it is there or was not made. */
  private addingMedia(artifact: AgentArtifact, path: string): (made: boolean) => void {
    this.adding.add(path)
    return (made) => {
      const info = made ? statOf(path) : undefined
      const folder = this.list.find((a) => a.id === artifact.id && a.type === 'folder')
      if (artifact.type !== 'folder') {
        if (info) this.addedMedia.set(basename(path), info.mtimeMs)
      } else if (folder && !this.disposed) {
        if (info?.isFile()) {
          this.ownWrites.set(path, info.mtimeMs)
          folder.updatedBy = 'user'
          folder.seenAt = Date.now()
        }
        // Looked at now, as the user's doing: the watcher then finds nothing new.
        this.scan(false, new Set([folder.path]))
      }
      this.adding.delete(path)
    }
  }

  /** A file at the top the user added to a document, still as they added it: one the agent wrote over is the agent's. */
  private isAddedMedia(name: string): boolean {
    const path = join(this.root, name)
    if (this.adding.has(path)) return true
    const mtime = this.addedMedia.get(name)
    if (mtime === undefined) return false
    const now = statOf(path)
    if (!now || now.mtimeMs === mtime) return true
    this.addedMedia.delete(name)
    return false
  }

  rename(artifactId: string, title: string) {
    const artifact = this.find(artifactId)
    artifact.customTitle = title.trim() || undefined
    artifact.title = artifact.customTitle || derivedTitle(this.pathOf(artifact), artifact.type)
    this.host.changed()
  }

  /**
   * Renames a file or sub-folder of a folder artifact on disk, in its own folder, as the user's doing; its comments,
   * versions and copy of unsaved edits follow. Refused, with nothing changed, while the agent writes there, for a file
   * no longer there, or a name `entryNameError` refuses. Once the disk rename is done, what fails after is logged and
   * the rest still runs (the files on disk are the truth). The new "/"-separated path, and whether it is a folder.
   */
  renameEntry(artifactId: string, file: string, name: string): { file: string; folder: boolean } {
    this.start()
    const artifact = this.find(artifactId)
    const parts = file.split('/').filter(Boolean)
    if (artifact.type !== 'folder' || !parts.length) throw new Error('Only a file or folder inside a folder artifact is renamed this way.')
    if (artifact.writing) throw new Error('The agent is writing in this folder.')
    const old = parts.join('/')
    const from = this.resolveFile(artifact, old)
    const info = artifact.gone ? undefined : statOf(from)
    if (!info || !(info.isFile() || info.isDirectory())) throw new Error('That file is no longer in the folder.')
    const current = parts.pop()!
    const error = entryNameError(name, current, entrySiblings(this.entries(artifactId), old))
    if (error !== null) throw new Error(error || 'Type a new name.')
    const renamed = [...parts, name].join('/')
    const to = this.resolveFile(artifact, renamed)
    const there = statOf(to)
    // Taken on disk (one the list does not show); on macOS and Windows a case-only change is the same file.
    if (there && !(there.ino === info.ino && there.dev === info.dev)) throw new Error(`A ${there.isDirectory() ? 'folder' : 'file'} named ${name} already exists.`)
    // A file deleted earlier keeps its comments, versions and unsaved copy until the next start: never mixed or dropped.
    const held = this.heldBy(artifactId, renamed)
    if (held) throw new Error(`A ${held} named ${name} already exists.`)
    try {
      if (current.toLowerCase() === name.toLowerCase()) {
        // Through a hidden name, which the scans skip: a case-insensitive disk would take the new name for the old one.
        const step = join(dirname(from), `.renshi-rename-${randomUUID()}`)
        renameSync(from, step)
        renameSync(step, to)
      } else renameSync(from, to)
    } catch (err) {
      throw new Error(notSaved(err), { cause: err })
    }
    const after = (what: string, run: () => void) => {
      try {
        run()
      } catch (err) {
        console.error(`Agent artifacts: renamed ${old} to ${renamed}, but its ${what} could not follow`, err)
      }
    }
    const moved = (path: string) => (path === old ? renamed : path.startsWith(`${old}/`) ? renamed + path.slice(old.length) : undefined)
    after('watch records', () => this.renamedOnDisk(from, to))
    after('comments', () => {
      for (const c of this.host.data.comments) {
        const file = c.artifactId === artifactId ? moved(c.file) : undefined
        if (file !== undefined) c.file = file
      }
    })
    after('versions', () => {
      for (const { dir, file, versions } of this.histories(artifactId)) {
        const next = moved(file)
        if (next === undefined) continue
        const dest = this.versionDir(artifactId, next)
        // `heldBy` refused a name with versions: never written over.
        if (existsSync(dest)) throw new Error(`versions already at ${next}`)
        renameSync(dir, dest)
        writeJsonAtomic(join(dest, 'versions.json'), { file: next, versions } satisfies VersionIndex)
      }
    })
    after('unsaved edits', () => {
      for (const { path, text, base } of this.copies.list()) {
        const next = path.startsWith(`${artifactId}/`) ? moved(path.slice(artifactId.length + 1)) : undefined
        if (next === undefined) continue
        this.copies.keep(`${artifactId}/${next}`, { text, base })
        this.copies.keep(path, null)
      }
    })
    // The tree lists the folder again when `updatedAt` moves, which a nested rename alone does not.
    artifact.updatedAt = Math.max(Date.now(), artifact.updatedAt + 1, statOf(this.pathOf(artifact))?.mtimeMs ?? 0)
    artifact.updatedBy = 'user'
    artifact.seenAt = Math.max(Date.now(), artifact.updatedAt)
    if (!artifact.customTitle) artifact.title = derivedTitle(this.pathOf(artifact), 'folder')
    this.host.changed()
    return { file: renamed, folder: info.isDirectory() }
  }

  /**
   * Whether comments, versions or an unsaved copy are kept under `path` (a file deleted this run, or files of a deleted
   * folder): 'file' or 'folder', so a rename there is refused like a name taken on disk.
   */
  private heldBy(artifactId: string, path: string): 'file' | 'folder' | undefined {
    const files = [
      ...this.host.data.comments.filter((c) => c.artifactId === artifactId).map((c) => c.file),
      ...this.histories(artifactId).map((h) => h.file),
      ...this.copies.list().flatMap((c) => (c.path.startsWith(`${artifactId}/`) ? [c.path.slice(artifactId.length + 1)] : []))
    ]
    if (files.some((f) => f.startsWith(`${path}/`))) return 'folder'
    if (files.includes(path) || existsSync(this.versionDir(artifactId, path))) return 'file'
    return undefined
  }

  /** What the scans know of the files under `from` now goes by `to`, as the user's: the watcher finds nothing new there. */
  private renamedOnDisk(from: string, to: string) {
    const under = (path: string) => path === from || path.startsWith(from + sep)
    for (const map of [this.mtimes, this.ownWrites]) for (const path of [...map.keys()]) if (under(path)) map.delete(path)
    for (const path of [...this.agentChanged]) if (under(path)) this.agentChanged.delete(path)
    const info = statOf(to)
    const files = info?.isDirectory() ? (walk(to)?.files ?? []) : info ? [{ abs: to, mtime: info.mtimeMs }] : []
    for (const { abs, mtime } of files) {
      this.mtimes.set(abs, mtime)
      this.ownWrites.set(abs, mtime)
    }
  }

  markSeen(artifactId: string) {
    const artifact = this.find(artifactId)
    if ((artifact.seenAt ?? 0) >= artifact.updatedAt) return
    // The time it was seen, so versions snapshotted until now count as seen (their `at` is later than the file's mtime).
    artifact.seenAt = Date.now()
    this.host.changed()
  }

  delete(artifactId: string) {
    const artifact = this.find(artifactId)
    // Another one may be at the place of one that is gone.
    if (!artifact.gone) rmSync(this.pathOf(artifact), { recursive: true, force: true })
    this.forget(artifactId)
    this.host.changed()
  }

  /** Drops an artifact's record, comments and versions (its files are already gone). */
  private forget(artifactId: string) {
    const data = this.host.data
    data.agentArtifacts = data.agentArtifacts.filter((a) => a.id !== artifactId)
    data.comments = data.comments.filter((c) => c.artifactId !== artifactId)
    this.dropVersions(artifactId)
  }

  private dropVersions(artifactId: string) {
    this.leaving.delete(artifactId)
    rmSync(join(this.historyRoot, artifactId), { recursive: true, force: true })
    for (const { path } of this.copies.list()) if (path.startsWith(`${artifactId}/`)) this.copies.keep(path, null)
  }

  // ---- what the user typed and did not save --------------------------------------

  /** Deleted on disk, with nothing of the user's: off the list now, its versions in a moment. */
  private letGo(artifact: AgentArtifact) {
    const { data } = this.host
    const comments = data.comments.filter((c) => c.artifactId === artifact.id)
    data.agentArtifacts = data.agentArtifacts.filter((a) => a !== artifact)
    data.comments = data.comments.filter((c) => c.artifactId !== artifact.id)
    const timer = setTimeout(() => this.dropVersions(artifact.id), GONE_MS)
    timer.unref?.()
    this.leaving.set(artifact.id, { artifact, comments, timer })
  }

  /** The artifact text of the user's is for, back if it was just let go: they were typing as the agent deleted it. */
  private keepFor(artifactId: string): AgentArtifact {
    const left = this.leaving.get(artifactId)
    if (!left) return this.find(artifactId)
    clearTimeout(left.timer)
    this.leaving.delete(artifactId)
    const { data } = this.host
    data.agentArtifacts.push({ ...left.artifact, gone: true, writing: false })
    data.comments.push(...left.comments)
    this.host.changed()
    return this.find(artifactId)
  }

  /** It has text the user typed and never saved: a copy of unsaved edits, or a version of them. */
  private holdsEdits(artifactId: string): boolean {
    return this.copies.list().some(({ path }) => path.startsWith(`${artifactId}/`)) || this.histories(artifactId).some(({ versions }) => versions.some(isUnsaved))
  }

  /** Keeps a copy of the user's unsaved edits, for a window that goes without asking; null: they are saved or dropped. */
  keepUnsaved(artifactId: string, file: string, edits: Omit<UnsavedEdits, 'path'> | null) {
    const path = `${artifactId}/${file}`
    if (!edits) return this.copies.keep(path, null)
    this.keepFor(artifactId)
    this.copies.keep(path, edits)
  }

  unsaved(): UnsavedArtifactEdits[] {
    return this.copies.list().flatMap(({ path, text, base }) => {
      const slash = path.indexOf('/')
      const artifact = this.list.find((a) => a.id === path.slice(0, slash))
      return artifact ? [{ artifactId: artifact.id, path: artifact.path, file: path.slice(slash + 1), text, base }] : []
    })
  }

  /** Drops the versions of a folder's file that is no longer there. */
  forgetFile(artifactId: string, file: string) {
    const artifact = this.find(artifactId)
    if (artifact.type !== 'folder' || existsSync(this.resolveFile(artifact, file))) throw new Error('That file is still there.')
    rmSync(this.versionDir(artifactId, file), { recursive: true, force: true })
    this.copies.keep(`${artifactId}/${file}`, null)
    this.host.changed()
  }

  // ---- the agent's tools -----------------------------------------------------

  /** Where the agent should write a new artifact; the title and description apply once it appears. */
  create(name: string, type: AgentArtifactType, title?: string, description?: string): string {
    const extension = type === 'file' ? (/\.[a-z0-9]{1,10}$/i.exec(name)?.[0].toLowerCase() ?? '.txt') : type === 'document' ? '.md' : ''
    let slug = (type === 'file' && name.toLowerCase().endsWith(extension) ? name.slice(0, -extension.length) : name)
      .toLowerCase()
      .replace(/\.(md|markdown)$/, '')
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^[-.]+|-+$/g, '')
      .slice(0, 80)
    if (!slug) slug = 'artifact'
    const path = slug + extension
    this.start()
    const existing = this.list.find((a) => a.path === path)
    if (existing) {
      if (title) this.rename(existing.id, title)
      if (description) existing.description = description
    } else this.pendingMeta.set(path, { title, description })
    if (type === 'folder') mkdirSync(join(this.root, path), { recursive: true })
    return join(this.root, path)
  }

  /** The artifact at an absolute path, or a path relative to the artifacts folder. */
  byPath(path: string): AgentArtifact {
    const rel = relative(this.root, resolve(this.root, path))
    const top = rel.split(sep)[0]
    const artifact = this.list.find((a) => a.path === top && !a.gone)
    if (!artifact || rel.startsWith('..')) throw new Error(`No artifact at ${path}. Artifacts live in ${this.root}.`)
    return artifact
  }

  setTitle(path: string, title: string, description?: string) {
    this.scan()
    const rel = relative(this.root, resolve(this.root, path)).split(sep)[0]
    const artifact = this.list.find((a) => a.path === rel)
    if (!artifact) {
      this.pendingMeta.set(rel, { title, description })
      return
    }
    if (description !== undefined) artifact.description = description
    this.rename(artifact.id, title)
  }

  // ---- comments --------------------------------------------------------------

  addComment(artifactId: string, { file, anchor, body }: Pick<ArtifactComment, 'file' | 'anchor' | 'body'>): ArtifactComment {
    this.find(artifactId)
    return this.threads.add({ artifactId, file }, { anchor, body })
  }

  // ---- versions --------------------------------------------------------------

  /**
   * At a start: the version folders of files gone from their folder artifact. Version history opens from the file, so
   * those versions could not be reached any more; pruning only here keeps a file the agent moved and moved back. A file
   * with unsaved edits of the user's keeps them, and its row (`entries`).
   */
  private pruneHistory() {
    const copies = new Set(this.copies.list().map(({ path }) => path))
    for (const artifact of this.list) {
      if (artifact.type !== 'folder') continue
      for (const { dir, file, versions } of this.histories(artifact.id)) {
        try {
          const path = containedPath(this.pathOf(artifact), file)
          if (path && !existsSync(path) && !versions.some(isUnsaved) && !copies.has(`${artifact.id}/${file}`)) rmSync(dir, { recursive: true, force: true })
        } catch (err) {
          console.error('Agent artifacts: cannot prune versions', dir, err)
        }
      }
    }
  }

  /** The version indexes of an artifact's files, each with its folder; a broken one is left out. */
  private histories(artifactId: string): (VersionIndex & { dir: string })[] {
    const root = join(this.historyRoot, artifactId)
    let hashes: string[]
    try {
      hashes = readdirSync(root)
    } catch {
      return []
    }
    return hashes.flatMap((hash) => {
      const dir = join(root, hash)
      try {
        const index = readJson<Partial<VersionIndex> | null>(join(dir, 'versions.json'), { fallback: null, guard: isRecord, cache: true })
        return typeof index?.file === 'string' && Array.isArray(index.versions) ? [{ dir, file: index.file, versions: index.versions }] : []
      } catch {
        return []
      }
    })
  }

  private versionDir(artifactId: string, file: string): string {
    return join(this.historyRoot, artifactId, createHash('sha1').update(file || '.').digest('hex').slice(0, 12))
  }

  /** A broken index is kept aside (json-file.ts) and reads as none: the version files it listed stay, see `addVersion`. */
  private readIndex(artifactId: string, file: string): VersionIndex {
    const guard = (v: unknown) => isRecord(v) && Array.isArray(v.versions)
    return readJson<VersionIndex>(join(this.versionDir(artifactId, file), 'versions.json'), { fallback: { file, versions: [] }, guard })
  }

  versions(artifactId: string, file: string): ArtifactVersion[] {
    this.find(artifactId)
    return this.readIndex(artifactId, file).versions
  }

  readVersion(artifactId: string, file: string, versionId: string): string {
    const version = this.versions(artifactId, file).find((v) => v.id === versionId)
    if (!version) throw new Error('That version no longer exists.')
    return readFileSync(join(this.versionDir(artifactId, file), `${version.number}.md`), 'utf8')
  }

  /** Puts a version back; what was there is kept as a version of its own first. */
  restore(artifactId: string, file: string, versionId: string): Promise<ArtifactFile> {
    const artifact = this.find(artifactId)
    const text = this.readVersion(artifactId, file, versionId)
    const path = this.resolveFile(artifact, file)
    const disk = existsSync(path) ? readSmall(path) : null
    if (disk?.kind === 'text') this.addVersion(artifact, file, disk.text, artifact.updatedBy, undefined, true)
    this.save(artifact, file, text, disk?.mtime ?? 0, true)
    return this.read(artifactId, file)
  }

  /**
   * Keeps `text` as the newest version of the file unless it already is. The user's saves within a
   * few minutes of their previous version replace it, so typing does not flood the history.
   */
  private addVersion(artifact: AgentArtifact, file: string, text: string, author: 'agent' | 'user', label?: string, separate = false) {
    const dir = this.versionDir(artifact.id, file)
    const index = this.readIndex(artifact.id, file)
    const last = index.versions.at(-1)
    if (last && readFileSync(join(dir, `${last.number}.md`), 'utf8') === text) return
    mkdirSync(dir, { recursive: true })
    const now = Date.now()
    if (!separate && !label && last && last.author === 'user' && author === 'user' && !last.label && now - last.at < USER_VERSION_WINDOW) {
      last.at = now
      writeFileSync(join(dir, `${last.number}.md`), text)
    } else {
      // With no index (a broken one was kept aside), numbers go past the files already there, never over them.
      const number = (last?.number ?? highestVersionFile(dir)) + 1
      writeFileSync(join(dir, `${number}.md`), text)
      index.versions.push({ id: randomUUID(), number, at: now, author, label })
      while (index.versions.length > MAX_VERSIONS) {
        const old = index.versions.shift()
        if (old) rmSync(join(dir, `${old.number}.md`), { force: true })
      }
    }
    writeJsonAtomic(join(dir, 'versions.json'), index)
    if (!file) artifact.versions = index.versions.length
  }
}

const isUnsaved = (version: ArtifactVersion) => version.label === UNSAVED

/** The highest `<n>.md` in a version folder, 0 when there is none. */
function highestVersionFile(dir: string): number {
  return readdirSync(dir).reduce((high, name) => Math.max(high, Number(/^(\d+)\.md$/.exec(name)?.[1] ?? 0)), 0)
}

/** Folders never watched, walked, counted or versioned in a folder artifact (hidden ones are skipped anyway). */
const SKIPPED_NAMES = new Set(['node_modules', '.git'])
const GIT_PATH = /(^|[\\/])\.git([\\/]|$)/i
const SKIPPED_PATH = /(^|[\\/])(node_modules|\.git)([\\/]|$)/

/**
 * The top-level entries of the artifacts folder some watch events touched (their paths are relative to it, with
 * either separator), or 'all' when one came without a name (the platform did not say).
 */
export function changedEntries(names: Iterable<string | null>): Set<string> | 'all' {
  const top = new Set<string>()
  for (const name of names) {
    if (!name) return 'all'
    const first = name.split(/[\\/]/)[0]
    if (first) top.add(first)
  }
  return top
}

/** What a top-level entry of the artifacts folder is, or null for one that is not an artifact. */
function typeOf(entry: Dirent, listed: ReadonlySet<string>): AgentArtifactType | null {
  if (entry.isDirectory()) return entry.name.startsWith('.') ? null : 'folder'
  if (!entry.isFile() || !listed.has(entry.name)) return null
  return isMarkdown(entry.name) ? 'document' : 'file'
}

/** A file within the viewer's limit, read in one go with its mtime. */
function readSmall(path: string): Exclude<ArtifactFile, { kind: 'missing' }> {
  const { mtimeMs: mtime } = statSync(path)
  const bytes = readFileSync(path)
  const size = bytes.length
  if (isBinary(bytes) || size > MAX_FILE) return { kind: 'binary', mtime, size }
  return { kind: 'text', text: bytes.toString('utf8'), mtime, size, ...(!isUtf8(bytes) && { readOnly: 'encoding' as const }) }
}

/** The text of a file the app edits and versions; undefined for one it does not (not text, not UTF-8, over 1 MB). */
function editableText(path: string): string | undefined {
  if (statSync(path).size > MAX_FILE) return undefined
  const file = readSmall(path)
  return file.kind === 'text' && !file.readOnly ? file.text : undefined
}

/** Why a file could not be written, for the user. */
function notSaved(err: unknown): string {
  const code = (err as NodeJS.ErrnoException).code ?? ''
  if (['EACCES', 'EPERM', 'EROFS'].includes(code)) return 'This file is read-only on disk.'
  if (code === 'EBUSY') return 'Another program is using this file.'
  if (code === 'ENOSPC') return 'The disk is full.'
  return err instanceof Error ? err.message : String(err)
}

interface EntryFiles {
  files: { abs: string; mtime: number }[]
  /** The entry's own mtime (a folder's; 0 for a file, which carries its own). */
  mtime: number
  /** Every folder could be read: the file count is the real one. */
  complete: boolean
}

/** A path's stat, or undefined when it is gone or cannot be read now (EACCES, an antivirus's EBUSY on Windows). */
function statOf(abs: string) {
  try {
    return statSync(abs, { throwIfNoEntry: false })
  } catch {
    return undefined
  }
}

/** A top-level entry's files, or undefined when the entry itself cannot be read now (gone, locked). */
function readEntry(abs: string, type: AgentArtifactType): EntryFiles | undefined {
  const stat = statOf(abs)
  if (!stat) return undefined
  if (type !== 'folder') return { files: [{ abs, mtime: stat.mtimeMs }], mtime: 0, complete: true }
  const walked = walk(abs)
  return walked && { ...walked, mtime: stat.mtimeMs }
}

/**
 * Every file of a folder, nested ones included (hidden ones skipped), with its mtime. A folder inside it that cannot
 * be read is skipped (`complete` false); undefined when the folder itself cannot be.
 */
function walk(dir: string): Omit<EntryFiles, 'mtime'> | undefined {
  const files: { abs: string; mtime: number }[] = []
  let complete = true
  const visit = (d: string): boolean => {
    let entries
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      complete = false
      return false
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || SKIPPED_NAMES.has(e.name) || files.length >= MAX_ENTRIES) continue
      const abs = join(d, e.name)
      if (e.isDirectory()) visit(abs)
      else if (e.isFile()) {
        const stat = statOf(abs)
        if (stat) files.push({ abs, mtime: stat.mtimeMs })
      }
    }
    return true
  }
  if (!visit(dir)) return undefined
  return { files, complete }
}

/** The first `# ` heading of a document (or of a folder's README/index), else the name; another file's name as it is. */
function derivedTitle(abs: string, type: AgentArtifactType): string {
  if (type === 'file') return basename(abs)
  const name = basename(abs).replace(/\.(md|markdown)$/i, '')
  const doc =
    type === 'document' ? abs : ['README.md', 'readme.md', 'index.md'].map((f) => join(abs, f)).find((f) => existsSync(f))
  if (doc) {
    try {
      const head = readStart(doc, 4096).replace(/^---\n[\s\S]*?\n---\n/, '')
      const heading = headingIn(head)
      if (heading) return heading
    } catch {
      /* unreadable: the name will do */
    }
  }
  return name.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}
