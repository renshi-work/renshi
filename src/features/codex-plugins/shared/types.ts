import type { ChatId } from '../../../shared/core/ids'

/** A Codex plugin installed and switched on, as Codex lists it (`plugin/installed` of `codex app-server`). */
export interface CodexPlugin {
  /** `<name>@<marketplace>`: what its tag names (`plugin://<id>`). */
  id: string
  name: string
  marketplace: string
  /** Its interface's display name, else its name: "SoWhatSsistant". */
  displayName: string
  /** Its interface's short description: "Par Arnault Vandeveld · Votre assistant Odoo made by SoWhat!". */
  description?: string
  /** Its composer icon, else its logo, as a data URL: a file on this computer only (a remote URL is never fetched). */
  icon?: string
}

/** What the "@" menu shows of a chat's plugins. */
export type CodexPluginList =
  /** Codex listed them (none: no group). */
  | { status: 'ready'; plugins: CodexPlugin[] }
  /** Codex could not be asked (older, slow, failed): "Codex's plugins could not be read". */
  | { status: 'unreadable' }

/**
 * A Codex plugin tagged in one message: the "@" menu's pick. Single-use like a FileRef; its section of the message
 * carries the tag `[@<displayName>](plugin://<id>)` for Codex, the name alone for another agent.
 */
export interface PluginRef {
  kind: 'plugin-ref'
  id: string
  /** Holds ref.json, the same data. */
  dir: string
  createdAt: number
  /** Went out with a message (`Attachables.markSent`). */
  sent?: true
  /** The chat it was attached in. */
  capturedIn?: ChatId
  /** The plugin as it was when picked (its icon included, for the pill). */
  plugin: CodexPlugin
}

/** `window.api.codexPlugins`: a chat's Codex plugins, for the composer's "@" menu. */
export interface CodexPluginsCalls {
  /** The plugins the chat's Codex has: `ready` with none for a chat on another agent. Read again past 60 s. */
  list(chatId: ChatId): Promise<CodexPluginList>
  /** Attaches a plugin (by `CodexPlugin.id`) to the chat's next message: the new (or already attached) ref's id. */
  attach(chatId: ChatId, pluginId: string): Promise<string>
}
