import { adfToMarkdown } from './adf'
import type { Activity, Ticket, TicketDetail } from './types'

/** What the pages and server.ts hand to chats and sessions: no `@renshi/app` nor the pages' packages here. */

/** A ticket's page in the app: what a pill of it opens. */
export const ticketPath = (key: string) => `/tickets/${key}`

const section = (title: string, text?: string | false) => text && `## ${title}\n\n${text}`

/**
 * A ticket as it goes to a chat (dragged, Attach to chat, Start session): what the page has loaded, nothing fetched
 * for it. A row only has its own facts; the ticket's page gives everything on it.
 */
export function ticketItem(ticket: Ticket, detail?: TicketDetail) {
  const facts = [
    `Title: ${ticket.title}`,
    `Type: ${ticket.type.name}`,
    `Status: ${ticket.status.name}`,
    `Assignee: ${ticket.assignee?.name ?? 'Unassigned'}`,
    ticket.reporter && `Reporter: ${ticket.reporter.name}`,
    detail?.priority && `Priority: ${detail.priority}`,
    ticket.parent && `Part of: ${ticket.parent.key} ${ticket.parent.title}`,
    ticket.points !== undefined && `Points: ${ticket.points}`,
    detail && detail.labels.length > 0 && `Labels: ${detail.labels.join(', ')}`,
    ...(detail?.fields ?? []).map((f) => `${f.name}: ${f.value}`)
  ]
  const comments = (detail?.activity ?? []).flatMap((a) => (a.kind === 'comment' ? [commentText(a)] : []))
  // What to check first, then the rest: the start of it is what the pill's card shows.
  const text = [
    detail?.brief && section(detail.brief.kind === 'criteria' ? 'Acceptance criteria' : 'Steps to reproduce', adfToMarkdown(detail.brief.body)),
    detail?.description && section('Description', adfToMarkdown(detail.description)),
    section('Facts', facts.filter(Boolean).join('\n')),
    detail && section('Sub-tasks', detail.subtasks.map((t) => `- ${t.key} ${t.title} (${t.status.name})`).join('\n')),
    detail && section('Links', detail.links.map((l) => `- ${l.label} ${l.key} ${l.title} (${l.status.name})`).join('\n')),
    detail && section('Attachments', detail.attachments.map((a) => `- ${a.name}`).join('\n')),
    section('Comments', comments.join('\n\n')),
    detail && `Link: ${detail.url}`
  ]
  return {
    id: ticket.id,
    key: ticket.key,
    title: ticket.title,
    kind: ticket.type.name,
    meta: [ticket.status.name, detail?.priority, ticket.assignee?.name].filter(Boolean).join(' · '),
    text: text.filter(Boolean).join('\n\n'),
    url: detail?.url,
    path: ticketPath(ticket.key)
  }
}

type Comment = Extract<Activity, { kind: 'comment' }>

const commentText = (c: Comment) => `**${c.who?.name ?? 'Someone'}** (${c.at.slice(0, 10)}):\n${adfToMarkdown(c.body)}`

export const commentItem = (ticket: TicketDetail, comment: Comment) => ({
  id: comment.id,
  title: `${comment.who?.name ?? 'Someone'} on ${ticket.key}`,
  kind: 'Comment',
  text: `${commentText(comment)}\n\nTicket: ${ticket.key} ${ticket.title}\nLink: ${ticket.url}`,
  url: ticket.url,
  path: `${ticketPath(ticket.key)}?comment=${comment.id}`
})
