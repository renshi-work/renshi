import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync, type Dirent, type FSWatcher } from 'node:fs'
import { open } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import { containedPath, isRecord, readJson, writeJsonAtomic } from '../../../main/platform'
import { MAX_ENTRIES, MAX_FILE, firstPart, folderEntries, isBinary, isUtf8 } from '../../files/main'
import { mediaKind } from '../../../shared/core/media'
import type {
  AgentArtifact,
  AgentArtifactType,
  ArtifactComment,
  ArtifactEntry,
  ArtifactFile,
  ArtifactVersion,
  ArtifactWriteResult,
  CommentAnchor,
  PageCommentPatch
} from '../shared'
import { TopLevel, isMarkdown } from './top-level'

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
  /** Files the agent changed since its writing last settled (pictures, videos and sounds left out): the text ones are versioned. */
  private agentChanged = new Set<string>()
  /** Titles and descriptions the agent gave before writing the file, by path relative to the root. */
  private pendingMeta = new Map<string, { title?: string; description?: string }>()

  private topLevel = new TopLevel()

  constructor(private host: AgentArtifactStoreHost) {}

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
    this.stopWatching()
    if (this.scanTimer) clearTimeout(this.scanTimer)
    if (this.settleTimer) clearTimeout(this.settleTimer)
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
    const listed = new Set(this.topLevel.listed(this.root, entries.filter((e) => e.isFile()).map((e) => e.name)))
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
      let byUser = false
      for (const f of files) {
        const before = this.mtimes.get(f.abs)
        this.mtimes.set(f.abs, f.mtime)
        if (before === f.mtime) continue
        if (this.ownWrites.get(f.abs) === f.mtime) byUser = true
        else if (!initial || before === undefined) {
          byAgent = true
          // Found at a start: only documents, whose versions are read at every one. A save keeps what it replaces anyway.
          if (isMarkdown(f.abs) || (!initial && !mediaKind(f.abs))) this.agentChanged.add(f.abs)
        }
      }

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
    // Deleted on disk: so are its comments and versions (unless the whole folder was missing at the start).
    for (const gone of this.keepMissing ? [] : this.list.filter((a) => !seen.has(a.path))) {
      this.forget(gone.id)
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
    return artifact.type === 'folder' ? folderEntries(this.pathOf(artifact)) : []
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
    const artifact = this.find(artifactId)
    const path = this.resolveFile(artifact, file)
    const disk = existsSync(path) ? readSmall(path) : null
    if (disk && (disk.kind !== 'text' || disk.readOnly)) throw new Error('This file is not edited in the app: it is too large, or not UTF-8 text.')
    const current = disk?.mtime ?? 0
    if (current !== baseMtime) {
      if (disk?.text !== text) {
        this.addVersion(artifact, file, text, 'user', 'Your unsaved edits', true)
        this.host.changed()
        return { mtime: current, conflict: true }
      }
      return { mtime: current }
    }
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
    this.addVersion(artifact, file, text, 'user')
    artifact.updatedAt = Math.max(artifact.updatedAt, mtime)
    artifact.updatedBy = 'user'
    artifact.seenAt = Date.now()
    if (artifact.type === 'document' && !artifact.customTitle) artifact.title = derivedTitle(path, 'document')
    this.host.changed()
    return { mtime }
  }

  rename(artifactId: string, title: string) {
    const artifact = this.find(artifactId)
    artifact.customTitle = title.trim() || undefined
    artifact.title = artifact.customTitle || derivedTitle(this.pathOf(artifact), artifact.type)
    this.host.changed()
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
    rmSync(this.pathOf(artifact), { recursive: true, force: true })
    this.forget(artifactId)
    this.host.changed()
  }

  /** Drops an artifact's record, comments and versions (its files are already gone). */
  private forget(artifactId: string) {
    const data = this.host.data
    data.agentArtifacts = data.agentArtifacts.filter((a) => a.id !== artifactId)
    data.comments = data.comments.filter((c) => c.artifactId !== artifactId)
    rmSync(join(this.historyRoot, artifactId), { recursive: true, force: true })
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
    const artifact = this.list.find((a) => a.path === top)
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

  comment(commentId: string): ArtifactComment {
    const comment = this.comments.find((c) => c.id === commentId)
    if (!comment) throw new Error(`No comment ${commentId}.`)
    return comment
  }

  addComment(artifactId: string, input: { file: string; anchor: CommentAnchor; body: string }): ArtifactComment {
    this.find(artifactId)
    const comment: ArtifactComment = {
      id: shortId(),
      artifactId,
      file: input.file,
      anchor: input.anchor,
      body: input.body.trim(),
      createdAt: Date.now(),
      status: 'open',
      replies: []
    }
    if (!comment.body) throw new Error('The comment is empty.')
    this.comments.push(comment)
    this.host.changed()
    return comment
  }

  updateComment(commentId: string, patch: PageCommentPatch) {
    const comment = this.comment(commentId)
    // An edit moved the passage or changed its text: the thread stays on it, whatever it now says.
    const { anchor } = patch
    if (anchor && anchor.type === comment.anchor.type && anchor.type !== 'file' && (anchor.type === 'text' ? anchor.quote : anchor.text)) comment.anchor = anchor
    if (patch.body !== undefined) comment.body = patch.body.trim() || comment.body
    if (patch.outdated !== undefined) comment.outdated = patch.outdated || undefined
    if (patch.status && patch.status !== comment.status) {
      comment.status = patch.status
      if (patch.status === 'resolved') {
        comment.resolvedBy = 'user'
        comment.resolvedAt = Date.now()
      } else {
        comment.resolvedBy = undefined
        comment.resolvedAt = undefined
      }
    }
    this.host.changed()
  }

  /** A reply from the user reopens the thread: it goes to the agent with the next message. */
  reply(commentId: string, body: string, author: 'user' | 'agent') {
    const comment = this.comment(commentId)
    const text = body.trim()
    if (!text) throw new Error('The reply is empty.')
    comment.replies.push({ id: shortId(), author, body: text, createdAt: Date.now() })
    if (author === 'user') {
      comment.status = 'open'
      comment.resolvedBy = undefined
      comment.resolvedAt = undefined
    }
    this.host.changed()
  }

  deleteComment(commentId: string) {
    this.host.data.comments = this.comments.filter((c) => c.id !== commentId)
    this.host.changed()
  }

  /** The artifact's comments not sent yet, now marked sent. */
  takeOpenComments(artifactId: string, chatId: ArtifactComment['sentIn']): ArtifactComment[] {
    const open = this.comments.filter((c) => c.artifactId === artifactId && c.status === 'open')
    for (const c of open) {
      c.status = 'sent'
      c.sentIn = chatId
    }
    if (open.length) this.host.changed()
    return open
  }

  // ---- versions --------------------------------------------------------------

  /**
   * At a start: the version folders of files gone from their folder artifact. Version history opens from the file, so
   * those versions could not be reached any more; pruning only here keeps a file the agent moved and moved back.
   */
  private pruneHistory() {
    for (const artifact of this.list) {
      if (artifact.type !== 'folder') continue
      const dir = join(this.historyRoot, artifact.id)
      let hashes: string[]
      try {
        hashes = readdirSync(dir)
      } catch {
        continue
      }
      for (const hash of hashes) {
        try {
          const index = readJson<Partial<VersionIndex> | null>(join(dir, hash, 'versions.json'), { fallback: null, guard: isRecord, cache: true })
          if (typeof index?.file !== 'string' || !index.file) continue
          const path = containedPath(this.pathOf(artifact), index.file)
          if (path && !existsSync(path)) rmSync(join(dir, hash), { recursive: true, force: true })
        } catch (err) {
          console.error('Agent artifacts: cannot prune versions', join(dir, hash), err)
        }
      }
    }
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

  /** Puts a version back; what was there is kept as a version first. */
  restore(artifactId: string, file: string, versionId: string): Promise<ArtifactFile> {
    const artifact = this.find(artifactId)
    const text = this.readVersion(artifactId, file, versionId)
    const path = this.resolveFile(artifact, file)
    if (existsSync(path)) this.addVersion(artifact, file, readFileSync(path, 'utf8'), artifact.updatedBy, undefined, true)
    this.writeText(artifactId, file, text, existsSync(path) ? statSync(path).mtimeMs : 0)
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

/** The highest `<n>.md` in a version folder, 0 when there is none. */
function highestVersionFile(dir: string): number {
  return readdirSync(dir).reduce((high, name) => Math.max(high, Number(/^(\d+)\.md$/.exec(name)?.[1] ?? 0)), 0)
}

/** Folders never watched, walked, counted or versioned in a folder artifact (hidden ones are skipped anyway). */
const SKIPPED_NAMES = new Set(['node_modules', '.git'])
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
      const head = readFileSync(doc, 'utf8').slice(0, 4096).replace(/^---\n[\s\S]*?\n---\n/, '')
      const heading = /^#\s+(.+?)\s*#*\s*$/m.exec(head)?.[1]
      if (heading) return heading
    } catch {
      /* unreadable: the name will do */
    }
  }
  return name.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

/** Short ids the agent can quote back ("c-3f9a2b"). */
const shortId = () => `c-${randomUUID().slice(0, 8)}`
