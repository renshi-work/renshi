import type { JSONContent } from '@tiptap/react'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { SessionMeta } from '../../../shared/core/sessions'
import type { MessagePart } from '../../../shared/core/transcript'
import type { SentVia } from '../../../shared/core/telemetry'
import { drafts, putDraft } from '@/chat/chats'
import { ATTACHMENT_NODE, jsonPillIds } from '@/chat/composer/message-editor'
import { chatsClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import { showError } from '@/lib/report'
import { createStore, useStore } from '@/lib/store'
import { readOpenSession } from '@/store/sessions/hooks'
import { readPills } from '@/workspace/pills'
import { stopRecording } from '../../../features/captures/renderer'

/**
 * The draft sessions (main's `SessionDrafts`) this window opened: each the page of a first message not sent yet. Their
 * words are in `drafts` (chat/chats.ts), like any chat's; here is which project each is for and how its Send went.
 */
export interface Unsent {
  /** The session's id, before and after its creation. */
  id: string
  chatId: ChatId
  /** `SessionMeta.project`. */
  project: string
  /** Opened in this order. */
  at: number
  /** Its session is being created: no longer a message to come back to, unless that fails. */
  sending?: true
  /** When its last creation failed (`at`'s order). */
  failed?: number
  /** Why, until the message or its place changes. */
  error?: string
}

/**
 * The message a project keeps: the latest failed one first, then the one opened last. `kept`: its box holds something,
 * or its workspace (a view, a browser).
 */
export function unsentOf(list: readonly Unsent[], project: string, kept: (u: Unsent) => boolean): Unsent | undefined {
  return list
    .filter((u) => u.project === project && !u.sending && kept(u))
    .sort((a, b) => (b.failed ?? 0) - (a.failed ?? 0) || b.at - a.at)[0]
}

/** A message that came back, then what was typed since it left; an attachment in both stays where it was. */
export function messageThen(message: JSONContent, since: JSONContent | undefined): JSONContent {
  const kept = new Set(jsonPillIds(message))
  const rest = (since?.content ?? []).map((paragraph) => ({
    ...paragraph,
    content: paragraph.content?.filter((node) => node.type !== ATTACHMENT_NODE || !kept.has(node.attrs?.id as string))
  }))
  const blank = (p: JSONContent) => !p.content?.some((node) => node.type !== 'text' || node.text?.trim())
  return rest.every(blank) ? message : { ...message, content: [...(message.content ?? []), ...rest] }
}

/** What failed, over the reason; no `name`: No project. */
export const creationFailed = (name: string | undefined) => (name ? `Could not start a session in ${name}` : 'Could not start the session')

const store = createStore<readonly Unsent[]>([])
let order = 0
const change = (id: string, next: (u: Unsent) => Unsent) =>
  store.set((list) => {
    const at = list.findIndex((u) => u.id === id)
    if (at === -1) return list
    const changed = next(list[at])
    return changed === list[at] ? list : list.with(at, changed)
  })
const find = (id: string) => store.get().find((u) => u.id === id)
const written = (chatId: ChatId) => drafts.has(chatId)
// A page with a view or a browser open is kept like one with words: its browsers' sign-ins are not lost. Files alone
// (the project folder, read-only) holds nothing of its own.
const holds = (key: string) => key.startsWith('app:') || key.startsWith('browser:')
const kept = (u: Unsent) => written(u.chatId) || readPills(u.id).order.some(holds)

export const unsent = {
  /** A draft opened, or moved to another project. */
  add({ id, activeChat, project }: Pick<SessionMeta, 'id' | 'activeChat' | 'project'>) {
    store.set((list) => [...list.filter((u) => u.id !== id), { id, chatId: activeChat, project, at: find(id)?.at ?? ++order }])
  },
  has: (id: string) => !!find(id),
  sending: (id: string) => !!find(id)?.sending,
  /** Its box holds words. */
  written: (id: string) => {
    const u = find(id)
    return !!u && written(u.chatId)
  },
  /** Its box holds words, or its workspace something open. */
  kept: (id: string) => {
    const u = find(id)
    return !!u && kept(u)
  },
  of: (project: string) => unsentOf(store.get(), project, kept),
  /** Nothing is written in these, nothing open: dropped when another page opens. */
  blank: () => store.get().filter((u) => !u.sending && !kept(u)).map((u) => u.id),
  /** It is a session now; its box keeps what is typed for the next message. */
  created(id: string) {
    store.set((list) => (find(id) ? list.filter((u) => u.id !== id) : list))
  },
  /** It is gone, its words with it. */
  forget(id: string) {
    const u = find(id)
    if (!u) return
    unsent.created(id)
    drafts.delete(u.chatId)
  },
  /** The message or its place changed: why it failed no longer says anything. */
  clearError: (id: string) => change(id, (u) => (u.error === undefined ? u : { ...u, error: undefined })),
  /**
   * Sends a draft's first message, which creates its session (`doc`: the same message, as written). When that fails the
   * message is back in its box, before what was typed since, whatever is on screen: above the box if it is there, else in
   * a toast. Never rejects. `via`: what the person pressed (`message_sent`'s `sent_via`: the message box, an app's button).
   * None of a draft's browsers is driven yet: a recording in any of them stops first, and goes with the message.
   */
  async send({ id, chatId, name }: { id: string; chatId: ChatId; name?: string }, doc: JSONContent, parts: MessagePart[], via: SentVia): Promise<boolean> {
    change(id, (u) => ({ ...u, sending: true, error: undefined }))
    try {
      for (const browserId of recording(id)) await stopRecording(browserId)
      await chatsClient.send(chatId, parts, via)
      unsent.created(id)
      return true
    } catch (err) {
      putDraft(chatId, messageThen(doc, drafts.get(chatId)))
      change(id, (u) => ({ ...u, sending: undefined, failed: ++order, error: errorMessage(err) }))
      if (readOpenSession()?.meta.id !== id) showError(creationFailed(name), err)
      return false
    }
  }
}

/** The draft's browsers being recorded, when it is the session on screen (whose browsers' states are loaded). */
function recording(id: string): BrowserId[] {
  const open = readOpenSession()
  if (open?.meta.id !== id) return []
  return (open.meta.browsers ?? []).filter((b) => open.browsers?.[b.id]?.recording).map((b) => b.id)
}

/** A project holds an unsent message ("Draft" in the lists of projects). */
export const hasUnsent = (project: string): boolean => !!unsent.of(project)

/** Why a draft's session could not be created, while it still applies. */
export const useUnsentError = (id: string): string | undefined => useStore(store, (list) => list.find((u) => u.id === id)?.error)

/** That draft's first message is being sent: its page takes no item meanwhile (Attach to chat). */
export const useUnsentSending = (id: string | undefined): boolean => useStore(store, (list) => !!id && !!list.find((u) => u.id === id)?.sending)
