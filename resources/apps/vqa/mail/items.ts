import type { AppItemData } from '@renshi/app-sdk'
import { listTime, messagesText } from './format'
import type { Conversation, ConversationText, ListQuery, ListRow } from './types'

/**
 * What a chat gets of Mail. A conversation (`draggable`, Ask agent): kind "Email", its id the conversation's (for
 * `onSession`), its text `conversationText`'s (server.ts: every message), else what the page already has. A selection or
 * a search: one item with a set (`setItem`), its first rows at once and the rest read with Mail's own tool.
 */
export type Item = AppItemData

/** Mail's own MCP server, as the manifest names it (`renshi.mcp.mail`), and its tool that lists a set's rest. */
export const MAIL_SERVER = 'mail'
export const REST_TOOL = 'list_conversations'

/** A set's rows the item carries (SDK's limit), and its ids (past them, the tool lists by query only). */
export const SET_ROWS = 50
export const SET_IDS = 10_000

const subjectOf = (subject: string) => subject.trim() || 'No subject'

/** A list row's: built from the row (a drag never waits for the server). `mailbox`: its name or address, with several. */
export function rowItem(row: ListRow, where: string, path: string, mailbox?: string): Item {
  const title = subjectOf(row.subject)
  const meta = [messagesText(Math.max(1, row.count)), row.where ?? where, mailbox].filter(Boolean).join(' · ')
  return {
    title,
    id: row.thread,
    kind: 'Email',
    meta,
    text: `Email conversation: ${title}\n${meta}\n${row.to ? 'To' : 'From'} ${row.people}\n\n${row.snippet}`,
    path
  }
}

/** The open conversation's: `text` once `conversationText` answered, its messages' starts until then. */
export function conversationItem(conversation: Conversation, text: ConversationText | undefined, path: string, mailbox?: string): Item {
  const title = subjectOf(conversation.subject)
  const meta = [messagesText(conversation.messages.length), conversation.where, mailbox].filter(Boolean).join(' · ')
  return {
    title,
    id: conversation.thread,
    kind: 'Email',
    meta,
    text:
      text?.text ??
      `Email conversation: ${title}\n${meta}\n\n${conversation.messages.map((m) => `From: ${m.from.name ? `${m.from.name} <${m.from.address}>` : m.from.address}\n${m.snippet}`).join('\n\n---\n\n')}`,
    path
  }
}

/** A row of a set: its subject, then who and when (and its mailbox, with several). */
export function setRow(row: ListRow, mailbox?: (row: ListRow) => string | undefined, now = Date.now()) {
  const line = [row.to ? `To ${row.people}` : row.people, listTime(row.at, now), mailbox?.(row)].filter(Boolean).join(' · ')
  return { id: row.thread, title: subjectOf(row.subject), line }
}

export interface SetSource {
  of: 'selection' | 'search'
  /** All of them, not only `rows`. */
  count: number
  /** The rows the page has, in its order (the first 50 go). */
  rows: ListRow[]
  /** Where: "Inbox", "All mailboxes" (`scopeOf`). */
  scope: string
  /** The search's words. */
  q?: string
  /** Every one's id, when the page knows them (a selection by ids). */
  ids?: string[]
  /** What lists them all on the server: the search, or a "Select all that match" (but `except`). */
  query?: ListQuery
  except?: string[]
  /** The list's path (`?q=`), the pill opens it. */
  path: string
  mailbox?: (row: ListRow) => string | undefined
  /** When it was taken. */
  at?: number
}

/**
 * A selection or a search as one item (`AppItemData.set`): the first 50 rows, the ids when known, and the call of
 * `list_conversations` that lists them all (by their ids past the rows, else by the query but `except`).
 */
export function setItem(source: SetSource): Item {
  const at = source.at ?? Date.now()
  const rows = source.rows.slice(0, SET_ROWS).map((r) => setRow(r, source.mailbox, at))
  const ids = source.ids?.slice(0, SET_IDS)
  const noun = source.count === 1 ? 'conversation' : 'conversations'
  const rest =
    source.query && (source.count > rows.length || source.of === 'search')
      ? { server: MAIL_SERVER, tool: REST_TOOL, input: { query: source.query, ...(source.except?.length && { except: source.except }) } }
      : ids && ids.length > rows.length
        ? { server: MAIL_SERVER, tool: REST_TOOL, input: { threads: ids } }
        : undefined
  const title = source.of === 'search' ? `Search: ${source.q ?? ''}`.trim() : `${source.count} ${noun}`
  const meta = `${source.count} ${noun} · ${source.scope}`
  const head = source.of === 'search' ? `A search in Mail (${source.scope}): ${source.q ?? ''}` : `A selection in Mail (${source.scope})`
  const more = source.count > rows.length ? `\n\n${source.count - rows.length} more: read them with Mail's ${REST_TOOL} tool.` : ''
  return {
    title,
    kind: 'Email',
    meta,
    text: `${head}\n${meta}\n\n${rows.map((r) => `- ${r.title} (${r.line})`).join('\n')}${more}`,
    path: source.path,
    set: {
      of: source.of,
      count: source.count,
      noun: 'conversation',
      ...(source.q && { query: source.q }),
      scope: source.scope,
      at,
      rows,
      ...(ids && ids.length && { ids }),
      ...(rest && { rest })
    }
  }
}
