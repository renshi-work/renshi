import { existsSync, rmSync } from 'node:fs'
import { isSingleUse, type Attachable, type AttachableKind } from '../../shared/attachables'
import type { ChatId } from '../../shared/core/ids'
import type { QueuedMessage, TranscriptItem } from '../../shared/core/transcript'
import { kindDir } from '../attachables'
import type { AttachablesView } from '../attachables/kind'

/** The attachables a queued message carries (they count as attached: nothing sweeps them). */
export const queuedIds = (message: QueuedMessage): string[] => message.parts.flatMap((p) => ('artifactId' in p ? [p.artifactId] : []))

/** A chat's part of the session file the ledger reads and writes: what its next message carries, and what it sent. */
export interface LedgerChat {
  items: TranscriptItem[]
  attached: string[]
  queue?: QueuedMessage[]
}

/** The session file's fields the ledger works on: the same objects the session saves, never copies. */
export interface LedgerData {
  artifacts: Attachable[]
  chats: Record<ChatId, LedgerChat>
}

/** What the ledger needs from its session. */
export interface AttachablesHost {
  /** One left the ledger (already out of the list, still in the chats' drafts and on disk): the session's slices react. */
  deleted(attachable: Attachable): void
  /** One left the ledger: the open chats' queued messages lose its pill. */
  forget(id: string): void
  /** Something changed: save and show the session's attachables. */
  changed(): void
  /** The session's files folder, where each Attachable gets its own (`folder`). */
  filesDir(): string
}

/**
 * The session's Attachables (`StoredSession.artifacts`) and which chat's next message carries each one
 * (`StoredChat.attached`, and queued messages). Works on the session file's own arrays, so what it changes is what the
 * session saves. Deleting one runs the session's hooks (`AttachablesHost.deleted`), then takes it out of every draft and
 * removes its folder.
 */
export class Attachables {
  /** The items of the pills on the app's clipboard (the last copy or cut in a composer): `sweepDetached` spares them, so a pill cut now still pastes after the next message. Not saved: a launch sweeps them. */
  private held = new Set<string>()

  /** Sessions saved before `sent` was set on every message: one-message items found in a sent message are marked sent. */
  constructor(
    private data: LedgerData,
    private host: AttachablesHost
  ) {
    for (const a of this.list) if (isSingleUse(a) && !a.sent && this.wasSent(a)) a.sent = true
  }

  /** Every attachable of the session, oldest first (the saved array itself). */
  get list(): Attachable[] {
    return this.data.artifacts
  }

  /** A kept one (not a sent message's copy). */
  find(id: string): Attachable | undefined {
    return this.list.find((a) => a.id === id)
  }

  /**
   * A kept one, else the copy a sent message of any chat (closed ones included) holds; throws "That artifact was
   * deleted." when there is none or its folder is gone.
   */
  require(id: string): Attachable {
    const sent = Object.values(this.data.chats).flatMap((c) => c.items.flatMap((i) => (i.kind === 'user' ? (i.artifacts ?? []) : [])))
    const attachable = [...this.list, ...sent].find((a) => a.id === id)
    if (!attachable || !existsSync(attachable.dir)) throw new Error('That artifact was deleted.')
    return attachable
  }

  /** What `chatId`'s next message carries (the saved array itself). */
  attached(chatId: ChatId): string[] {
    const chat = this.data.chats[chatId]
    if (!chat) throw new Error('That chat no longer exists.')
    return chat.attached
  }

  /** Keeps a new one; with a chat, attached to its next message. Nothing is shown until `changed`. */
  add(attachable: Attachable, chatId?: ChatId | null) {
    const draft = chatId ? this.attached(chatId) : undefined
    this.list.push(attachable)
    draft?.push(attachable.id)
  }

  /**
   * Attaches one to `chatId`'s next message, or takes it off; whether that changed anything (then it shows: `changed`).
   * One-message items taken off stay until the next message or launch (`sweepDetached`), so undo in the composer brings
   * them back.
   */
  attach(chatId: ChatId, id: string, attach: boolean): boolean {
    if (!this.find(id)) throw new Error('That artifact no longer exists.')
    const attached = this.attached(chatId)
    const index = attached.indexOf(id)
    if (attach === (index !== -1)) return false
    if (attach) attached.push(id)
    else attached.splice(index, 1)
    this.host.changed()
    return true
  }

  /** Puts `next` in `current`'s place in the list. Nothing is shown until `changed`. */
  replace(current: Attachable, next: Attachable) {
    const index = this.list.indexOf(current)
    if (index === -1) throw new Error('That artifact no longer exists.')
    this.list[index] = next
  }

  /** What the messages being written carry, every chat's (closed ones included); queued ones carry theirs until they go out. */
  attachedIds(): Set<string> {
    return new Set(Object.values(this.data.chats).flatMap((c) => [...c.attached, ...(c.queue ?? []).flatMap(queuedIds)]))
  }

  /**
   * The one-message items that went out with a message: from now on they are kept (the Uploads tab and the paperclip
   * only list sent uploads) and `sweepDetached` leaves them alone, even once the chat that sent them is deleted.
   * The one kept too when the message took a copy (`SessionSlice.beforeSend`).
   */
  markSent(attachables: Attachable[]) {
    for (const went of attachables) for (const a of [went, this.find(went.id)]) if (a && isSingleUse(a)) a.sent = true
  }

  /** It went out with a message: marked so, or in a sent message of any chat (closed ones included). */
  wasSent(attachable: Attachable): boolean {
    if (isSingleUse(attachable) && attachable.sent) return true
    return Object.values(this.data.chats).some((c) => c.items.some((i) => i.kind === 'user' && i.artifacts?.some((a) => a.id === attachable.id)))
  }

  /** The clipboard now holds these items' pills (and nothing else of this session's). */
  hold(ids: Iterable<string>) {
    this.held = new Set(ids)
  }

  /** Another copy took the clipboard. */
  release() {
    this.held.clear()
  }

  /**
   * Deletes the one-message items (test case selections, agent artifact chips, uploads, refs, app items) that were
   * taken off a message and never went: attached to no chat (closed ones included), not on the app's clipboard, sent
   * with no message. Run when a message goes and when the session loads.
   */
  sweepDetached() {
    const attached = this.attachedIds()
    const detached = this.list.filter((a) => isSingleUse(a) && !attached.has(a.id) && !this.held.has(a.id) && !this.wasSent(a))
    for (const a of detached) this.delete(a.id)
  }

  /**
   * Deletes one and its folder; what was deleted (undefined: nothing by that id). In this order: out of the list, the
   * session's hooks (`host.deleted`, which may delete others), out of every chat's draft, out of the open chats' queues
   * (`host.forget`), its folder, `host.changed`. Messages it was sent with keep their copy of its details.
   */
  delete(id: string): Attachable | undefined {
    const index = this.list.findIndex((a) => a.id === id)
    if (index === -1) return undefined
    const [attachable] = this.list.splice(index, 1)
    this.host.deleted(attachable)
    for (const chat of Object.values(this.data.chats)) chat.attached = chat.attached.filter((a) => a !== id)
    this.host.forget(id)
    rmSync(attachable.dir, { recursive: true, force: true })
    this.host.changed()
    return attachable
  }

  /** Save and show (the session's `emitArtifacts`). */
  changed() {
    this.host.changed()
  }

  /** The ledger as one slice sees it: only `kinds` (`AttachablesView`). */
  view<K extends AttachableKind>(...kinds: K[]): AttachablesView<Extract<Attachable, { kind: K }>> {
    const wanted = new Set<AttachableKind>(kinds)
    const mine = (a: Attachable): a is Extract<Attachable, { kind: K }> => wanted.has(a.kind)
    return {
      list: () => this.list.filter(mine),
      add: (a, chatId) => this.add(a, chatId),
      changed: () => this.changed(),
      require: (id) => this.require(id),
      replace: (current, next) => this.replace(current, next),
      attachedTo: (chatId) => this.attached(chatId).flatMap((id) => this.list.filter((a) => a.id === id).filter(mine)),
      delete: (id) => void this.delete(id),
      wasSent: (a) => this.wasSent(a),
      folder: (kind, id, createdAt) => kindDir(this.host.filesDir(), kind, id, createdAt)
    }
  }
}
