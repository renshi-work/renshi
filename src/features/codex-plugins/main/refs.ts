import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChatId } from '../../../shared/core/ids'
import type { AttachablesView } from '../../../main/attachables/kind'
import type { CodexPlugin, PluginRef } from '../shared'

/** The session's Attachables of kind `plugin-ref`; `folder` = <session files folder>/plugin-refs/<time>-<id>. */
export type PluginRefsLedger = Pick<AttachablesView<PluginRef>, 'add' | 'changed' | 'attachedTo' | 'folder'>

/** What a session's plugin refs need from the session. */
export interface PluginRefsHost {
  attachables: PluginRefsLedger
}

/** The Codex plugins tagged in a session's messages (`session.pluginRefs`): each a `plugin-ref` going out with one message. */
export class SessionPluginRefs {
  constructor(private host: PluginRefsHost) {}

  /** `plugin` attached to `chatId`'s next message: the ref already attached for it, else a new one (its ref.json in its folder). */
  attach(chatId: ChatId, plugin: CodexPlugin): string {
    const ledger = this.host.attachables
    const attached = ledger.attachedTo(chatId).find((a) => a.plugin.id === plugin.id)
    if (attached) return attached.id
    const id = randomUUID()
    const createdAt = Date.now()
    const ref: PluginRef = { kind: 'plugin-ref', id, dir: ledger.folder('plugin-ref', id, createdAt), createdAt, plugin, capturedIn: chatId }
    writeFileSync(join(ref.dir, 'ref.json'), JSON.stringify(ref, null, 2))
    ledger.add(ref, chatId)
    ledger.changed()
    return id
  }
}
