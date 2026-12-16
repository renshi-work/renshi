import { randomUUID } from 'node:crypto'
import { cpSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { Emitter } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import { isArtifactRef, type AgentArtifactType, type AgentArtifactsEvents, type ArtifactComment, type ArtifactRef } from '../shared'
import type { AttachablesView } from '../../../main/attachables/kind'
import { sentComment } from '../../files/main'
import { AgentArtifactStore, type AgentArtifactData } from './store'

/** What a session's agent artifacts need from the session. */
export interface AgentArtifactsHost {
  /** The session's id (the events carry it). */
  readonly sessionId: string
  /** The session file's own object: its `agentArtifacts` and `comments` (StoredSession), never a copy. */
  readonly data: AgentArtifactData
  /** The folder the session works in. */
  cwd(): string
  /** The session's files folder: artifacts in its artifacts/, their versions in artifact-history/. */
  filesDir(): string
  /** Creates the files folder, git-ignoring itself (main/sessions/files.ts `ensureFilesDir`). */
  ensureFilesDir(): void
  /** Where the copies of unsaved edits go: in the app's own data, removed with the session. */
  readonly unsavedDir: string
  /** The session's artifact chips among its other Attachables: the session's ledger, seen through the `artifact-ref` kind. */
  attachables: ArtifactRefLedger
  /** The `agentArtifacts` contract's events. */
  readonly events: Emitter<AgentArtifactsEvents>
  /** Saves the session's file (without telling the renderer: `changed` does). */
  save(): void
  /** The agent wrote a new artifact (telemetry). */
  created(kind: AgentArtifactType): void
  /** The session's chats now, closed ones included: those told of a rename with their next message. */
  chatIds(): ChatId[]
}

/** A rename inside a folder artifact the session's chats are told of with their next message (in memory: a quit drops it). */
interface Renamed {
  /** Relative to the session's folder ("/"-separated), absolute when the files folder is elsewhere. */
  from: string
  to: string
  /** The chats that existed at the rename and were not told yet. */
  untold: Set<ChatId>
}

/**
 * The session's Attachables of kind `artifact-ref` (the core ledger's view; this feature never sees the others): `delete`
 * runs the session's hooks again; `folder` = <session files folder>/artifact-refs/<time>-<id>.
 */
export type ArtifactRefLedger = Pick<AttachablesView<ArtifactRef>, 'list' | 'add' | 'changed' | 'attachedTo' | 'wasSent' | 'delete' | 'folder'>

/** The record each chip's folder holds. */
const REF_RECORD = 'ref.json'

/**
 * What a session's agents write for the user to read, edit and comment (`session.agentArtifacts`, GLOSSARY.md "Agent
 * artifact"): the store over its artifacts folder (`store`), and the chips (`artifact-ref`) that hand an artifact, or a
 * file inside a folder artifact, back to the agent with one message. A session slice: a turn's end scans the folder,
 * a message going out fills its chips with the artifact's title and open comments.
 */
export class SessionAgentArtifacts {
  /** The artifacts folder, the records, versions and comments. */
  readonly store: AgentArtifactStore
  /** The user's renames inside folder artifacts, oldest first, until every chat then is told (`note`). */
  private renames: Renamed[] = []

  /**
   * Touches nothing on disk: the folder is made, scanned and watched from `start` (the session shown, a message going
   * out, an artifact created), so sessions never opened in this launch cost nothing.
   */
  constructor(private host: AgentArtifactsHost) {
    this.store = new AgentArtifactStore({
      cwd: () => host.cwd(),
      filesDir: () => host.filesDir(),
      ensureFilesDir: () => host.ensureFilesDir(),
      unsavedDir: host.unsavedDir,
      data: host.data,
      changed: () => this.changed(),
      created: (kind) => host.created(kind)
    })
  }

  /** Makes, scans and watches the artifacts folder; safe to call again. Artifacts written while Renshi was closed show up. */
  start() {
    this.store.start()
  }

  /** Saves the session and sends the artifacts and comments as they are now. */
  private changed() {
    this.host.save()
    const { agentArtifacts, comments } = this.host.data
    this.host.events.changed({ sessionId: this.host.sessionId, agentArtifacts, comments })
  }

  /** Shows one in the session's Artifacts tab (check_app: an app being built renders there, its preview at `path`). */
  show(artifactId: string, path?: string) {
    this.host.events.show({ sessionId: this.host.sessionId, artifactId, ...(path && { path }) })
  }

  /** Where a file of the artifact is, for the file manager: the artifact itself without `file`. */
  revealPath(artifactId: string, file?: string): string {
    const artifact = this.store.find(artifactId)
    return file ? this.store.resolveFile(artifact, file) : this.store.pathOf(artifact)
  }

  /**
   * The chip that takes an agent artifact (and its unsent comments), or a file or sub-folder inside a folder artifact
   * ("/"-separated `file`), to the chat's next message; the one attached already, if any. With no chat, a chip for the
   * chat about to be made for it (core's `adoptCaptures`).
   */
  attach(chatId: ChatId | null, artifactId: string, file?: string): ArtifactRef {
    const artifact = this.store.find(artifactId)
    const parts = file ? file.split('/').filter(Boolean) : []
    const part = parts.join('/')
    let fileType: 'file' | 'dir' | undefined
    let path = this.store.pathOf(artifact)
    if (file) {
      if (artifact.type !== 'folder') throw new Error('Only a folder artifact has files to attach.')
      if (!parts.length || isAbsolute(file) || parts.some((p) => p === '..' || p === '.')) throw new Error('That file is not part of the artifact.')
      path = this.store.resolveFile(artifact, join(...parts))
      const info = statSync(path, { throwIfNoEntry: false })
      if (!info) throw new Error('That file is no longer in the folder.')
      fileType = info.isDirectory() ? 'dir' : 'file'
    }
    const ledger = this.host.attachables
    if (chatId) {
      const attached = ledger.attachedTo(chatId).find((a) => a.artifactId === artifactId && (a.file ?? '') === part)
      if (attached) return attached
    }
    const id = randomUUID()
    const createdAt = Date.now()
    const ref: ArtifactRef = {
      kind: 'artifact-ref',
      id,
      dir: ledger.folder('artifact-ref', id, createdAt),
      createdAt,
      ...(chatId && { capturedIn: chatId }),
      artifactId,
      ...(part ? { file: part, fileType, folder: artifact.title } : {}),
      title: part ? parts[parts.length - 1] : artifact.title,
      type: artifact.type,
      path,
      comments: []
    }
    writeRef(ref)
    ledger.add(ref, chatId)
    ledger.changed()
    return ref
  }

  /**
   * A comment belongs to the artifact; `chatId` only says which message box gets the artifact's chip (whose message then
   * takes every open comment of the artifact). Null: a chip for a new chat ("New chat"), which adopts it.
   */
  addComment(chatId: ChatId | null, artifactId: string, input: Pick<ArtifactComment, 'file' | 'anchor' | 'body'>): { comment: ArtifactComment; ref: ArtifactRef } {
    const comment = this.store.addComment(artifactId, input)
    return { comment, ref: this.attach(chatId, artifactId) }
  }

  /** Deletes the agent's file or folder; chips for it that were not sent go too. */
  delete(artifactId: string) {
    this.store.delete(artifactId)
    const ledger = this.host.attachables
    for (const ref of ledger.list().filter((r) => r.artifactId === artifactId)) {
      if (!ledger.wasSent(ref)) ledger.delete(ref.id)
    }
  }

  /**
   * Renames a file or sub-folder of a folder artifact on disk (`AgentArtifactStore.renameEntry`); the chips that were not
   * sent follow (sent messages keep theirs), and the session's chats are told with their next message (`note`). The new
   * path, and whether it is a folder.
   */
  renameEntry(artifactId: string, file: string, name: string): { file: string; folder: boolean } {
    const artifact = this.store.find(artifactId)
    const old = file.split('/').filter(Boolean).join('/')
    const abs = (path: string) => join(this.store.pathOf(artifact), ...path.split('/'))
    const result = this.store.renameEntry(artifactId, file, name)
    const renamed = result.file
    try {
      const ledger = this.host.attachables
      let changed = false
      for (const ref of ledger.list()) {
        if (ref.artifactId !== artifactId || !ref.file || ledger.wasSent(ref)) continue
        const next = ref.file === old ? renamed : ref.file.startsWith(`${old}/`) ? renamed + ref.file.slice(old.length) : undefined
        if (next === undefined) continue
        ref.file = next
        ref.title = next.slice(next.lastIndexOf('/') + 1)
        ref.path = abs(next)
        writeRef(ref)
        changed = true
      }
      if (changed) ledger.changed()
    } catch (err) {
      console.error(`Agent artifacts: renamed ${old} to ${renamed}, but its chips could not follow`, err)
    }
    const shown = (path: string) => {
      const rel = relative(this.host.cwd(), path)
      return rel.startsWith('..') || isAbsolute(rel) ? path : rel.split(sep).join('/')
    }
    const untold = new Set(this.host.chatIds())
    if (untold.size) this.renames.push({ from: shown(abs(old)), to: shown(abs(renamed)), untold })
    return result
  }

  /** A folder copied into the artifacts folder as a folder artifact (an app to edit with the agent); its id. */
  importFolder(from: string, name: string, title: string): string {
    const dir = this.store.create(name, 'folder', title)
    cpSync(from, dir, { recursive: true, filter: (src) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(src) })
    this.store.rescan()
    return this.store.byPath(dir).id
  }

  // ---- session slice hooks ---------------------------------------------------

  /**
   * The chips going out with a message get the artifact's current title and its unsent comments, now marked sent; a
   * file's chip keeps the file's name, only its folder's title follows, and takes no comments (commenting attaches the
   * whole artifact).
   */
  beforeSend(chatId: ChatId, attachables: ReadonlyArray<{ kind: string }>) {
    this.start()
    for (const ref of attachables) {
      if (!isArtifactRef(ref)) continue
      const artifact = this.host.data.agentArtifacts.find((a) => a.id === ref.artifactId)
      if (!artifact) continue
      if (ref.file) {
        ref.folder = artifact.title
        writeRef(ref)
        continue
      }
      ref.title = artifact.title
      ref.comments = this.store.threads.takeOpen((c) => c.artifactId === ref.artifactId, chatId).map((c) => ({ ...sentComment(c), file: c.file }))
      writeRef(ref)
    }
  }

  /** The renames the chat was not told of yet, one line each, now told; undefined when there is none. */
  note(chatId: ChatId): string | undefined {
    const lines = this.renames.filter((r) => r.untold.delete(chatId)).map((r) => `The user renamed ${r.from} to ${r.to}.`)
    this.renames = this.renames.filter((r) => r.untold.size)
    return lines.length ? lines.join('\n') : undefined
  }

  /** The agent's turn ended: the folder is scanned again and nothing counts as being written any more. */
  turnEnded() {
    this.store.turnEnded()
  }

  dispose() {
    this.store.dispose()
  }
}

const writeRef = (ref: ArtifactRef) => writeFileSync(join(ref.dir, REF_RECORD), JSON.stringify(ref, null, 2))
