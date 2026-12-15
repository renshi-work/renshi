import { randomUUID } from 'node:crypto'
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import type { ChatId } from '../../../shared/core/ids'
import type { FolderEntry } from '../../files/shared'
import { folderEntries, keptFile } from '../../files/main'
import { isUpload, isUploadRef, type Upload, type UploadItem, type UploadRef } from '../shared'
import type { AttachablesView } from '../../../main/attachables/kind'
import type { ImageCodec } from './images'
import { writeUploads } from './write'

/** What a session's uploads need from the session. */
export interface UploadsHost {
  /** The session's uploads and upload refs among its other Attachables: the session's ledger, seen through those two kinds. */
  attachables: UploadsLedger
  /** Decodes pictures (Electron's `nativeImage`): an image too large for the agents is scaled down when it is copied. */
  images: ImageCodec
  /** The session is being created, so its files folder is about to change: resolves once it settled, whichever way. */
  settled?(): Promise<unknown> | undefined
}

/**
 * The session's Attachables of kind `upload` and `upload-ref` (the core ledger's view; this feature never sees the
 * others): `require` finds any Attachable, a sent message's copy included; `attachedTo` = this feature's ones in a chat's
 * next message; `delete` runs the session's hooks again; `folder` = <session files folder>/<uploads|upload-refs>/<time>-<id>.
 */
export type UploadsLedger = Pick<
  AttachablesView<Upload | UploadRef>,
  'list' | 'add' | 'changed' | 'require' | 'attachedTo' | 'wasSent' | 'delete' | 'folder'
>

/** An upload's copy, or a file or folder inside an uploaded folder: its absolute path, and that path relative to `upload.dir`. */
export interface UploadTarget {
  upload: Upload
  path: string
  rel: string
}

/** The record each ref folder holds. */
const REF_RECORD = 'ref.json'

/**
 * The files, folders and long texts the user gives the agent (`session.uploads`, GLOSSARY.md "Upload"), and the files
 * or folders inside an uploaded folder attached on their own (`upload-ref`). Copies live in the session's files folder;
 * the ledger keeps the records. A session slice: an upload deleted takes the refs pointing into it along, unless a
 * message carried them.
 */
export class SessionUploads {
  constructor(private host: UploadsHost) {}

  /** The copies being made now (`copied`). */
  private copying = new Set<Promise<unknown>>()

  /** Resolves once the copies being made now are in. */
  async copied(): Promise<void> {
    await Promise.allSettled(this.copying)
  }

  /** The session's uploads, oldest first (those still in a composer included). */
  list(): Upload[] {
    return this.host.attachables.list().filter(isUpload)
  }

  /**
   * Copies files, folders, images and texts into the session's files folder and attaches them to the chat's next message
   * (also while its agent runs). Their ids, in the order of `items`.
   */
  async add(chatId: ChatId, items: UploadItem[]): Promise<string[]> {
    if (!items.length) return []
    await this.host.settled?.()
    const adding = this.write(chatId, items)
    this.copying.add(adding)
    return adding.finally(() => this.copying.delete(adding))
  }

  private async write(chatId: ChatId, items: UploadItem[]): Promise<string[]> {
    const ledger = this.host.attachables
    const uploads = await writeUploads(items, { folder: (id, createdAt) => this.host.attachables.folder('upload', id, createdAt), images: this.host.images })
    for (const upload of uploads) {
      upload.capturedIn = chatId
      ledger.add(upload, chatId)
    }
    ledger.changed()
    return uploads.map((u) => u.id)
  }

  /** One upload (a sent message's copy included); throws for anything else. */
  get(id: string): Upload {
    const upload = this.host.attachables.require(id)
    if (!isUpload(upload)) throw new Error('That is not an upload.')
    return upload
  }

  /**
   * The copy of an upload, or with `file` of a file or folder inside an uploaded folder ("/"-separated), refusing what was
   * not copied and any path that leaves the copy.
   */
  target(id: string, file?: string): UploadTarget {
    const upload = this.get(id)
    if (!upload.file) throw new Error('This was not copied into the session.')
    const path = file ? uploadPartPath(upload, file) : join(upload.dir, upload.file)
    const rel = relative(upload.dir, path)
    keptFile(upload.dir, rel)
    return { upload, path, rel }
  }

  /** The files and folders of an uploaded folder's copy, dot files included; none for a file or a text. */
  entries(id: string): FolderEntry[] {
    const { upload, path } = this.target(id)
    return upload.source === 'folder' ? folderEntries(path, { hidden: true }) : []
  }

  /** "Download…": the file to copy and the name to save it under (a pasted text keeps its .txt name); a folder is refused. */
  copy(id: string, file?: string): { path: string; name: string } {
    const { upload, path } = this.target(id, file)
    if (!statSync(path).isFile()) throw new Error('Only files are saved from here.')
    return { path, name: file || upload.source === 'text' ? basename(path) : upload.name }
  }

  /** What the file manager shows: the copy, or a file or folder inside it; the upload's folder when nothing was copied. */
  revealPath(id: string, file?: string): string {
    const upload = this.get(id)
    const path = upload.file ? this.target(id, file).path : upload.dir
    return existsSync(path) ? path : upload.dir
  }

  /** The pill that takes a file or folder inside an uploaded folder to the chat's next message; the one attached already, if any. */
  attachPart(chatId: ChatId, id: string, file: string): string {
    const { upload, path } = this.target(id, file)
    const info = statSync(path, { throwIfNoEntry: false })
    if (!info) throw new Error('That file is no longer in the folder.')
    const ledger = this.host.attachables
    const attached = ledger.attachedTo(chatId).find((a) => isUploadRef(a) && a.uploadId === id && a.file === file)
    if (attached) return attached.id
    const refId = randomUUID()
    const createdAt = Date.now()
    const ref: UploadRef = {
      kind: 'upload-ref',
      id: refId,
      dir: this.host.attachables.folder('upload-ref', refId, createdAt),
      createdAt,
      capturedIn: chatId,
      uploadId: upload.id,
      folder: upload.name,
      file,
      type: info.isDirectory() ? 'dir' : 'file',
      path,
      size: info.isFile() ? info.size : 0
    }
    writeFileSync(join(ref.dir, REF_RECORD), JSON.stringify(ref, null, 2))
    ledger.add(ref, chatId)
    ledger.changed()
    return refId
  }

  /**
   * An Attachable left the session (a session slice hook, called for every kind): the pills pointing into a deleted
   * folder upload go with it, unless a message carried them.
   */
  deleted(attachable: { kind: string; id: string }) {
    if (!isUpload(attachable)) return
    const ledger = this.host.attachables
    for (const ref of ledger.list().filter(isUploadRef)) {
      if (ref.uploadId === attachable.id && !ledger.wasSent(ref)) ledger.delete(ref.id)
    }
  }
}

/** A file inside a folder upload's copy, refusing paths that leave it. */
export function uploadPartPath(upload: Upload, file: string): string {
  if (upload.source !== 'folder' || !upload.file) throw new Error('That is not a folder upload.')
  // Either separator: a backslash is one on Windows, and a part path comes from the renderer.
  const parts = file.split(/[\\/]/).filter(Boolean)
  if (!parts.length || parts.some((p) => p === '..' || p === '.')) throw new Error('That file is not part of the folder.')
  return join(upload.dir, upload.file, ...parts)
}
