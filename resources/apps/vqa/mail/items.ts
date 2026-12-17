import type { draggable } from '@renshi/app'
import { messagesText } from './format'
import type { Conversation, ConversationText, ListRow } from './types'

/**
 * A conversation as a chat gets it (`draggable`, `AttachToChatButton`): kind "Email", its id the conversation's (for
 * `onSession`), its text `conversationText`'s (server.ts: every message), else what the page already has.
 */
export type Item = Parameters<typeof draggable>[0]

const subjectOf = (subject: string) => subject.trim() || 'No subject'

/** A list row's: built from the row (a drag never waits for the server). */
export function rowItem(row: ListRow, where: string, path: string): Item {
  const title = subjectOf(row.subject)
  const meta = `${messagesText(Math.max(1, row.count))} · ${row.where ?? where}`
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
export function conversationItem(conversation: Conversation, text: ConversationText | undefined, path: string): Item {
  const title = subjectOf(conversation.subject)
  const meta = `${messagesText(conversation.messages.length)} · ${conversation.where}`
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

/** Several selected conversations, as one item: "3 conversations". */
export function selectionItem(rows: ListRow[], texts: (ConversationText | undefined)[], where: string, path: string): Item {
  return {
    title: `${rows.length} conversations`,
    kind: 'Email',
    meta: where,
    text: rows.map((row, i) => texts[i]?.text ?? rowItem(row, where, path).text).join('\n\n===\n\n'),
    path
  }
}
