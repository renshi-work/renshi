/**
 * What main knows of one Attachable kind (docs/adr/0002). A leaf: a feature defines its kinds against it
 * (`downloadKind`…), and core lists them all in `MAIN_KINDS` (main/attachables/index.ts), which features never import.
 * Also the ledger view a feature's slice works through (`AttachablesView`).
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Attachable } from '../../shared/attachables'
import type { ProviderId } from '../../shared/core/agents'
import type { ChatId } from '../../shared/core/ids'

/** One of an app's servers as the chat's agent sees it (an app item's set names it: `ChatConnector`). */
export interface PromptServer {
  installationId: string
  /** Its name in the app's manifest. */
  server: string
  /** Its name for this chat's agent (`mail_mail`). */
  name: string
}

/** What a prompt section may depend on besides the Attachable. */
export interface PromptContext {
  /** The chat has the app's tools (not "No profile"): comments on an agent artifact or a project file are answered with reply_to_comment only then; unknown: true. */
  appTools?: boolean
  /** False when the message sends its images as paths only (too many). */
  inlineImages: boolean
  /** The apps' servers the chat's agent has now (an app item's set says how to read the rest). */
  servers?: PromptServer[]
  /** The agent the message goes to (a Codex plugin's tag is for Codex only); unknown: undefined. */
  provider?: ProviderId
}

export interface MainKind<A> {
  /** Its group in the session's files folder: <files folder>/<folder>/<time>-<id> (`attachableDir`). */
  folder: string
  /** Its section of the message, starting with a "# " heading. */
  prompt(a: A, context: PromptContext): string
  /** The file the file manager selects for it: its video, picture or file, else its folder. */
  mainFile(a: A): string
  /** The pictures that go to the agent as images too (not only as paths), when they are still there. */
  images?(a: A): string[]
  /**
   * Who wrote its title when someone else did ("Linear", "web page"): the prompt's "[Attachment n: title]" fences it
   * (`untrusted`). Undefined: the user, Renshi, the agent or the project wrote it.
   */
  titleBy?(a: A): string | undefined
}

/** `file` inside `dir` when it is there, else `dir`. */
export const fileOrFolder = (dir: string, file: string | undefined): string => (file && existsSync(join(dir, file)) ? join(dir, file) : dir)

/**
 * A slice's window on the session's Attachables ledger (`Attachables.view` in main/sessions/attachables.ts): only its
 * kinds, except `require` and `delete`, which take any id. A feature's host names the members it uses
 * (`Pick<AttachablesView<Download>, 'list' | 'add' | 'changed' | 'folder'>`), so its tests fake only those.
 */
export interface AttachablesView<A extends Attachable> {
  /** Its kinds, oldest first: the session's own objects (a change to one is saved with the session). */
  list(): A[]
  /** Keeps a new one, attached to the chat's next message when one is given; nothing shows until `changed`. */
  add(attachable: A, chatId?: ChatId | null): void
  /** Something changed: save and show the session's Attachables. */
  changed(): void
  /**
   * Any Attachable of the session by id, kept or only held by a sent message (its copy there); throws "That artifact was
   * deleted." when there is none or its folder is gone. Not limited to the view's kinds: check the kind you expect.
   */
  require(id: string): Attachable
  /** Puts `next` in `current`'s place (a screenshot saved over itself); nothing shows until `changed`. */
  replace(current: A, next: A): void
  /** Its kinds that `chatId`'s next message carries, in the message's order; throws for a chat that no longer exists. */
  attachedTo(chatId: ChatId): A[]
  /** Deletes one (any kind) and its folder; the session's slices hear it (`SessionSlice.deleted`), then it shows. */
  delete(id: string): void
  /** It went out with a message (marked sent, or in a sent message of any chat). */
  wasSent(attachable: A): boolean
  /** A new, empty folder for one of its kinds: <session files folder>/<its kind's folder>/<time>-<id>. */
  folder(kind: A['kind'], id: string, createdAt: number): string
}
