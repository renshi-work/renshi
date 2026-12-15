import { randomUUID } from 'node:crypto'
import { realpathSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChatId } from '../../../shared/core/ids'
import type { Emitter } from '../../../shared/ipc-contract'
import { isInside } from '../../../main/platform'
import type { FileContent } from '../../files/shared'
import { insideFolder, readFileContent } from '../../files/main'
import { isFileRef, type DirEntry, type FileMatch, type FileRef, type FoundFiles, type ProjectFile, type ProjectFilesEvents, type ProjectFileWriteResult, type WatchedFile } from '../shared'
import type { AttachablesView } from '../../../main/attachables/kind'
import { isProtected } from './disk'
import { ProjectFileEdits } from './edits'
import { listDir } from './list'
import { findProjectFiles, projectFileLabel, searchProjectFiles } from './search'
import { ProjectFileWatch } from './watch'

/** What a session's project files need from the session. */
export interface ProjectFilesHost {
  /** The session's id (the events carry it). */
  readonly sessionId: string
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
}

/** The session's Attachables of kind `file-ref` (the core ledger's view); `folder` = <session files folder>/file-refs/<time>-<id>. */
export type ProjectFilesLedger = Pick<AttachablesView<FileRef>, 'list' | 'add' | 'changed' | 'attachedTo' | 'folder'>

/**
 * The project's files as a session sees them (`session.projectFiles`): the Files tab's listing and viewer, the user's
 * edits and what changes under them, the composer's @ search, and a file or folder attached as a reference
 * (`file-ref`: its path, never a copy). A session slice: a turn's end settles what the agent was writing.
 */
export class SessionProjectFiles {
  private edits: ProjectFileEdits
  private watcher: ProjectFileWatch
  private disposed = false

  constructor(
    private host: ProjectFilesHost,
    watching?: ConstructorParameters<typeof ProjectFileWatch>[1]
  ) {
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
  write(rel: string, text: string, base: string | null): Promise<ProjectFileWriteResult> {
    return this.edits.write(rel, text, base)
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
    const file = projectFileLabel(this.host.cwd(), this.host.appRepository(), path)
    const info = file ? statSync(path, { throwIfNoEntry: false }) : undefined
    if (!file || !info) throw new Error('That file is not in the project.')
    const ledger = this.host.attachables
    const attached = ledger.attachedTo(chatId).find((a) => isFileRef(a) && a.path === path)
    if (attached) return attached.id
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
    ref.capturedIn = chatId
    ledger.add(ref, chatId)
    ledger.changed()
    return id
  }

  // ---- session slice hooks ---------------------------------------------------

  turnEnded(chatId: ChatId) {
    this.watcher.turnEnded(chatId)
  }

  dispose() {
    this.disposed = true
    this.watcher.stop()
    this.edits.dispose()
  }
}
