import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { ChatId } from '../../../shared/core/ids'
import type { Emitter } from '../../../shared/ipc-contract'
import { isInside } from '../../../main/platform'
import type { AddedMedia, FileContent, MediaToAdd, UnsavedEdits } from '../../files/shared'
import { UnsavedFiles, addMedia, insideFolder, readFileContent, sentComment, type WebGet } from '../../files/main'
import {
  isFileRef,
  pathInSession,
  type DirEntry,
  type FileMatch,
  type FileRef,
  type FoundFiles,
  type ProjectFile,
  type ProjectFileComment,
  type ProjectFilesEvents,
  type ProjectFileWriteResult,
  type WatchedFile
} from '../shared'
import type { AttachablesView } from '../../../main/attachables/kind'
import { ProjectFileComments, type ProjectFileCommentsData } from './comments'
import { isProtected } from './disk'
import { createEntry, isFolder, renameEntry, trashEntry, type EntryKind } from './entries'
import { ProjectFileEdits } from './edits'
import { PasteError, pasteEntries } from './paste'
import { listDir } from './list'
import { findProjectFiles, projectFileLabel, searchProjectFiles } from './search'
import { ProjectFileWatch } from './watch'

/** What a session's project files need from the session. */
export interface ProjectFilesHost {
  /** The session's id (the events carry it). */
  readonly sessionId: string
  /** The session file's own object: its `fileComments` (StoredSession), never a copy. */
  readonly data: ProjectFileCommentsData
  /** The session's file refs among its other Attachables (the core ledger's view, seen through `file-ref`). */
  attachables: ProjectFilesLedger
  /** The folder the session works in (its worktree, or the project folder). */
  cwd(): string
  /** The project's app repository, when it has one: searched and attachable under its name. */
  appRepository(): string | undefined
  /** An agent of the session is working (`except`: in another chat than this one): what changes meanwhile is its doing. */
  agentWorking(except?: ChatId): boolean
  /** The `projectFiles` contract's events. */
  readonly events: Emitter<ProjectFilesEvents>
  /** Where the copies of unsaved edits go: in the app's own data, removed with the session. */
  readonly unsavedDir: string
  /** The session's first message is not sent (a draft, docs/adr/0009): its folder is only looked at, never written. */
  draft(): boolean
  /** The user saved a file of the folder: the session is no longer one where nothing happened. */
  edited(): void
  /** Saves the session's file (without telling the renderer: `commentsChanged` does). */
  save(): void
}

/** The session's Attachables of kind `file-ref` (the core ledger's view); `folder` = <session files folder>/file-refs/<time>-<id>. */
export type ProjectFilesLedger = Pick<AttachablesView<FileRef>, 'list' | 'add' | 'changed' | 'attachedTo' | 'folder'>

/**
 * The project's files as a session sees them (`session.projectFiles`): the Files tab's listing and viewer, the user's
 * edits and what changes under them, the composer's @ search, and a file or folder attached as a reference
 * (`file-ref`: its path, never a copy) with the user's comments on it. A session slice: a message going out takes the
 * open comments of its files, a turn's end settles what the agent was writing.
 */
export class SessionProjectFiles {
  /** The user's comments on the folder's files. */
  readonly comments: ProjectFileComments
  /** Copies of the edits not saved yet. */
  readonly unsaved: UnsavedFiles
  private edits: ProjectFileEdits
  private watcher: ProjectFileWatch
  private disposed = false

  constructor(
    private host: ProjectFilesHost,
    watching?: ConstructorParameters<typeof ProjectFileWatch>[1]
  ) {
    this.unsaved = new UnsavedFiles(host.unsavedDir)
    this.comments = new ProjectFileComments(
      host.data,
      () => host.cwd(),
      () => {
        host.save()
        host.events.commentsChanged({ sessionId: host.sessionId, comments: host.data.fileComments })
      }
    )
    this.edits = new ProjectFileEdits(
      () => host.cwd(),
      (real, version) => this.watcher.saved(real, version)
    )
    this.watcher = new ProjectFileWatch(
      {
        path: (rel) => this.path(rel),
        agentWorking: (except) => host.agentWorking(except),
        saw: (real, version) => this.edits.saw(real, version),
        follows: (real, told, version) => this.edits.follows(real, told, version),
        changed: (change) => host.events.fileChanged({ sessionId: host.sessionId, ...change })
      },
      watching
    )
  }

  /** Files and folders matching `query`, best first: the session's folder, then the app repository's under its name. */
  search(query: string): Promise<FileMatch[]> {
    return searchProjectFiles(this.host.cwd(), this.host.appRepository(), query)
  }

  /** The files of the session's folder matching `query`, best first: the Files tab's search. */
  find(query: string): Promise<FoundFiles> {
    return findProjectFiles(this.host.cwd(), query)
  }

  /** One level of the session's folder. */
  list(rel: string): Promise<DirEntry[]> {
    return listDir(this.host.cwd(), rel)
  }

  read(rel: string): Promise<FileContent> {
    return readFileContent(this.host.cwd(), rel)
  }

  /** A file for the editor: its text and the version `write` compares, or why it has none. */
  readText(rel: string): Promise<ProjectFile> {
    return this.edits.readText(rel)
  }

  /** The user's edit of a file read at `base` (null: it was deleted); nothing is written over someone else's change. */
  async write(rel: string, text: string, base: string | null): Promise<ProjectFileWriteResult> {
    this.writable()
    const result = await this.edits.write(rel, text, base)
    if (result.ok) this.host.edited()
    return result
  }

  /** Puts a picture, video or sound where the document at `rel` can show it: in `media/` beside it, unless the folder has it. */
  async addMedia(rel: string, media: MediaToAdd, get: WebGet): Promise<AddedMedia> {
    const cwd = this.host.cwd()
    const home = {
      root: cwd,
      document: relative(cwd, this.path(rel)).split(sep).join('/'),
      into: 'media' as const,
      check: () => this.check(),
      isProtected: (path: string, real: string) => isProtected(cwd, path, real)
    }
    const { src, made } = await addMedia(home, media, get)
    if (made && !this.disposed) this.host.edited()
    return { src }
  }

  /** Makes an empty file or folder at `rel` and the folders missing on the way (`createEntry`); never replaces. */
  async create(rel: string, kind: EntryKind): Promise<void> {
    this.check()
    await createEntry(this.host.cwd(), rel, kind)
    this.host.edited()
  }

  /** Renames a file or folder in its own folder (`renameEntry`); its comments stay with the old path. */
  async rename(from: string, to: string): Promise<void> {
    this.check()
    await renameEntry(this.host.cwd(), from, to)
    this.host.edited()
  }

  /** Moves a file or folder to the system's trash (`trashItem`, Electron's); never deletes it for good. */
  async trash(rel: string, trashItem: (path: string) => Promise<void>): Promise<void> {
    this.check()
    await trashEntry(this.host.cwd(), rel, trashItem)
    this.host.edited()
  }

  /** Copies files and folders from anywhere (absolute `sources`) into the folder `rel` (`pasteEntries`): the relative paths made. */
  async paste(rel: string, sources: readonly string[]): Promise<string[]> {
    this.check()
    try {
      const made = await pasteEntries(this.host.cwd(), rel, sources)
      if (made.length) this.host.edited()
      return made
    } catch (err) {
      // What was copied before a failure stays: the session holds it.
      if (err instanceof PasteError && err.made.length) this.host.edited()
      throw err
    }
  }

  /** Whether `rel` is a folder now; false when it is not there. */
  isFolder(rel: string): Promise<boolean> {
    return isFolder(this.host.cwd(), rel)
  }

  /**
   * Nothing is made or changed before the first message (the Files tab is read-only then), nor once the session is
   * closed or its folder gone (that would make the folder again).
   */
  private check() {
    this.writable()
    if (this.disposed) throw new Error('This session is closed.')
    if (!existsSync(this.host.cwd())) throw new Error('The folder this session works in is no longer there.')
  }

  /** Refused while the session is a draft: its folder is the project's, written only once the first message is sent. */
  private writable() {
    if (this.host.draft()) throw new Error('Files are read-only until the first message.')
  }

  keepUnsaved(rel: string, edits: Omit<UnsavedEdits, 'path'> | null) {
    // The session is gone, its copies with it: nothing is put back. A draft has none to keep: nothing is edited there.
    if (!this.disposed && !this.host.draft()) this.unsaved.keep(rel, edits)
  }

  /** The files open in the window: `fileChanged` is told for these until the next call, or the session goes. */
  async watch(files: WatchedFile[]): Promise<void> {
    if (!this.disposed) await this.watcher.set(files)
  }

  /**
   * Where a picture, video or PDF of the session's folder really is, for the `renshi-artifact://project/…` protocol.
   * Throws for one outside it, through a link too (unlike the viewer's text, a page can ask for these by itself), and
   * for git's and Renshi's own files.
   */
  servedFile(rel: string): string {
    const path = this.path(rel)
    const real = realpathSync.native(path)
    if (!isInside(realpathSync.native(this.host.cwd()), real) || isProtected(this.host.cwd(), path, real)) throw new Error('That file is not served.')
    return real
  }

  /** The absolute path of `rel`, refusing one that leaves the session's folder. */
  path(rel: string): string {
    return insideFolder(this.host.cwd(), rel)
  }

  /**
   * A file or folder of the session's folder or the app repository going out with the chat's next message as a
   * reference; the one already attached for that path, if any.
   */
  attach(chatId: ChatId, path: string): string {
    return this.refTo(chatId, path).id
  }

  /**
   * A comment is the file's, in this session; `chatId` only says which message box gets the file's chip (whose message
   * then takes every open comment of the file). Null: a chip for a new chat ("New chat"), which adopts it.
   */
  addComment(chatId: ChatId | null, rel: string, input: Pick<ProjectFileComment, 'anchor' | 'body'>): { comment: ProjectFileComment; ref: FileRef } {
    const path = this.path(rel)
    if (isProtected(this.host.cwd(), path)) throw new Error('This file belongs to git or to Renshi and takes no comments.')
    const info = statSync(path, { throwIfNoEntry: false })
    if (!info) throw new Error('That file is no longer in the folder.')
    if (!info.isFile()) throw new Error('Only a file of the folder takes comments.')
    const comment = this.comments.add(rel, input)
    return { comment, ref: this.refTo(chatId, path) }
  }

  /** The ref `attach` gives; with no chat, a new one for the chat about to be made for it (core's `adoptCaptures`). */
  private refTo(chatId: ChatId | null, path: string): FileRef {
    const file = projectFileLabel(this.host.cwd(), this.host.appRepository(), path)
    const info = file ? statSync(path, { throwIfNoEntry: false }) : undefined
    if (!file || !info) throw new Error('That file is not in the project.')
    const ledger = this.host.attachables
    const attached = chatId && ledger.attachedTo(chatId).find((a) => isFileRef(a) && a.path === path)
    if (attached) return attached
    const id = randomUUID()
    const createdAt = Date.now()
    const ref: FileRef = {
      kind: 'file-ref',
      id,
      dir: ledger.folder('file-ref', id, createdAt),
      createdAt,
      path,
      file,
      type: info.isDirectory() ? 'dir' : 'file',
      size: info.isFile() ? info.size : 0
    }
    writeFileSync(join(ref.dir, 'ref.json'), JSON.stringify(ref, null, 2))
    if (chatId) ref.capturedIn = chatId
    ledger.add(ref, chatId)
    ledger.changed()
    return ref
  }

  // ---- session slice hooks ---------------------------------------------------

  /**
   * The files going out with a message take their open comments, now marked sent, on a copy of the ref put in its place:
   * a file ref is not bound to one message (a sent one can be pasted or attached again), so what an earlier message
   * shows stays as it went. A file that is not there goes out with them all the same, saying so.
   */
  beforeSend(chatId: ChatId, attachables: { kind: string }[]) {
    attachables.forEach((ref, i) => {
      const path = isFileRef(ref) && ref.type === 'file' ? pathInSession(ref, this.host.cwd()) : undefined
      if (!isFileRef(ref) || !path) return
      const comments = this.comments.takeOpen(path, chatId).map(sentComment)
      if (!comments.length) return
      const sent: FileRef = { ...ref, comments, ...(!existsSync(ref.path) && { gone: true }) }
      attachables[i] = sent
    })
  }

  /** Unsaved edits keep the session: a launch deletes the blank ones, and ⌘N reuses them. */
  blocksBlank(): boolean {
    return this.unsaved.any()
  }

  turnEnded(chatId: ChatId) {
    this.watcher.turnEnded(chatId)
  }

  dispose() {
    this.disposed = true
    this.watcher.stop()
    this.edits.dispose()
  }
}
