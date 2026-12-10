import { randomUUID } from 'node:crypto'
import { statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChatId } from '../../../shared/core/ids'
import type { FileContent } from '../../files/shared'
import { insideFolder, readFileContent } from '../../files/main'
import { isFileRef, type DirEntry, type FileMatch, type FileRef } from '../shared'
import type { AttachablesView } from '../../../main/attachables/kind'
import { listDir } from './list'
import { projectFileLabel, searchProjectFiles } from './search'

/** What a session's project files need from the session. */
export interface ProjectFilesHost {
  /** The session's file refs among its other Attachables (the core ledger's view, seen through `file-ref`). */
  attachables: ProjectFilesLedger
  /** The folder the session works in (its worktree, or the project folder). */
  cwd(): string
  /** The project's app repository, when it has one: searched and attachable under its name. */
  appRepository(): string | undefined
}

/** The session's Attachables of kind `file-ref` (the core ledger's view); `folder` = <session files folder>/file-refs/<time>-<id>. */
export type ProjectFilesLedger = Pick<AttachablesView<FileRef>, 'list' | 'add' | 'changed' | 'attachedTo' | 'folder'>

/**
 * The project's files as a session sees them (`session.projectFiles`): the Files tab's listing and viewer, the
 * composer's @ search, and a file or folder attached as a reference (`file-ref`: its path, never a copy).
 */
export class SessionProjectFiles {
  constructor(private host: ProjectFilesHost) {}

  /** Files and folders matching `query`, best first: the session's folder, then the app repository's under its name. */
  search(query: string): Promise<FileMatch[]> {
    return searchProjectFiles(this.host.cwd(), this.host.appRepository(), query)
  }

  /** One level of the session's folder. */
  list(rel: string): Promise<DirEntry[]> {
    return listDir(this.host.cwd(), rel)
  }

  read(rel: string): Promise<FileContent> {
    return readFileContent(this.host.cwd(), rel)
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
}
