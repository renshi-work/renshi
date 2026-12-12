import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChatId } from '../../../shared/core/ids'
import type { AttachablesView } from '../../../main/attachables/kind'
import { appKey, appOfKey, type AppItem, type AppObject, type SessionAppItem } from '../shared'
import { retryLocked } from '../../../main/platform'
import { appItemOrigin, tellAppOfSession } from './apps'

/** What a session gives its apps' items: its ledger's app items, and itself as an app's server.ts sees it. */
export interface SessionAppItemsHost {
  /**
   * The session's app items (the core ledger's view): adding one attaches it to the chat's next message; `folder` = a new
   * item's folder in the session's files folder (`app-items/<time>-<id>/`), created.
   */
  attachables: Pick<AttachablesView<AppItem>, 'list' | 'add' | 'changed' | 'attachedTo' | 'folder'>
  /** The ids attached to a chat's next message (queued ones included), across the session's chats. */
  attachedIds(): Set<string>
  /** The session, as an app's `onSession` gets it. */
  session(): { id: string; title: string; project: string }
}

/**
 * A session's apps' items (the `app-item` Attachable kind): an item an app hands to a chat (dropped from its page, Attach
 * to chat, Start session), kept as the app gave it, and the app told once the session is on it (`onSession`).
 */
export class SessionAppItems {
  constructor(private host: SessionAppItemsHost) {}

  /** An app's item going out with the chat's next message: its content as the app gave it. The new attachable's id. */
  attach(chatId: ChatId, object: AppObject, started?: boolean): string {
    const id = randomUUID()
    const createdAt = Date.now()
    const { title, id: ownId, key, kind, meta, text, url, path } = object
    const item: AppItem = {
      kind: 'app-item',
      id,
      dir: this.host.attachables.folder('app-item', id, createdAt),
      createdAt,
      ...appItemOrigin(object.source),
      source: appKey(object.source),
      ...(started && { started }),
      item: { title, text, ...(ownId && { id: ownId }), ...(key && { key }), ...(kind && { kind }), ...(meta && { meta }), ...(url && { url }), ...(path && { path }) }
    }
    this.add(chatId, item)
    return id
  }

  /** The items of a message being written in another session, which this one replaces: same ids, so the draft's pills keep them. */
  take(chatId: ChatId, items: AppItem[]) {
    for (const item of items) this.add(chatId, { ...item, dir: this.host.attachables.folder('app-item', item.id, item.createdAt), capturedIn: undefined })
  }

  /** The items `chatId`'s next message carries, in its order (a session made again elsewhere takes them: `take`). */
  attachedTo(chatId: ChatId): AppItem[] {
    return this.host.attachables.attachedTo(chatId)
  }

  /** A message goes out: each item in it that no session was started from tells its app. */
  beforeSend(_chatId: ChatId, attachables: ReadonlyArray<{ kind: string }>) {
    for (const a of attachables) if (a.kind === 'app-item' && !(a as AppItem).started) this.tell(a as AppItem)
  }

  /** The apps' items its messages carry (`SessionMeta.appItems`); one taken off unsent no longer counts. */
  summary(): SessionAppItem[] | undefined {
    const attached = this.host.attachedIds()
    const items = new Map<string, SessionAppItem>()
    for (const a of this.host.attachables.list()) {
      if (!a.item.key || !(a.sent || attached.has(a.id))) continue
      const installation = a.installation && appKey({ kind: 'installation', installationId: a.installation.id })
      const from = [...new Set([a.source, installation].filter((k) => k !== undefined))]
      items.set(JSON.stringify([from, a.item.key]), { from, key: a.item.key })
    }
    return items.size ? [...items.values()] : undefined
  }

  private add(chatId: ChatId, item: AppItem) {
    retryLocked(() => writeFileSync(join(item.dir, 'item.json'), JSON.stringify(item, null, 2)))
    item.capturedIn ??= chatId
    this.host.attachables.add(item, chatId)
    this.host.attachables.changed()
    if (item.started) this.tell(item)
  }

  /** This session is on an app's item now. */
  private tell({ source, item }: AppItem) {
    if (source) void tellAppOfSession(appOfKey(source), item, this.host.session())
  }
}
