import type { Comment, ItemDetail, RichText, WorkItem } from './types'

/** What the pages and server.ts hand to chats and sessions: no `@renshi/app` nor the pages' packages here. */

/** A work item's page in the app: what a pill of it opens. */
export const itemPath = (id: number) => `/items/${id}`
export const itemKey = (id: number) => `#${id}`

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Azure DevOps' HTML as plain text with markdown's lists and line breaks, for the agent and for notifications. */
export function htmlToText(html: string | undefined): string {
  if (!html) return ''
  return decodeEntities(
    html
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n- ')
      .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, '[picture: $1]')
      .replace(/<img[^>]*>/gi, '[picture]')
      .replace(/<\/(p|div|h\d|tr|ul|ol|blockquote|pre)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A rich text field as plain text: Markdown as it is. */
export const richToText = (text: RichText | undefined): string => (!text ? '' : 'html' in text ? htmlToText(text.html) : text.markdown.trim())

/** `&quot;`, `&#39;` and the like as the characters they stand for. */
export const decodeEntities = (text: string) =>
  text.replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (all, code: string) =>
    code[0] === '#' ? String.fromCodePoint(code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1))) : (ENTITIES[code.toLowerCase()] ?? all)
  )

/** One line of it, at most `max` characters. */
export function shorten(text: string, max: number): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

const section = (title: string, text?: string | false) => text && `## ${title}\n\n${text}`

/**
 * A work item as it goes to a chat (dragged, Attach to chat, Start session): what the page has loaded, nothing fetched
 * for it. A row only has its own facts; the item's page gives everything on it.
 */
export function workItemItem(item: WorkItem, detail?: ItemDetail, comments: Comment[] = []) {
  const facts = [
    `Title: ${item.title}`,
    `Type: ${item.type.name}`,
    `State: ${item.state.name}`,
    `Assigned to: ${item.assignee?.name ?? 'Unassigned'}`,
    `Project: ${item.project}`,
    `Area: ${item.area}`,
    `Iteration: ${item.iteration}`,
    item.priority !== undefined && `Priority: ${item.priority}`,
    detail?.severity && `Severity: ${detail.severity}`,
    item.effort !== undefined && `Effort: ${item.effort}`,
    item.tags.length > 0 && `Tags: ${item.tags.join(', ')}`,
    detail?.parentRef && `Parent: #${detail.parentRef.id} ${detail.parentRef.title ?? ''}`.trim(),
    ...(detail?.fields ?? []).map((f) => `${f.name}: ${f.value}`)
  ]
  // What to check first, then the rest: the start of it is what the pill's card shows.
  const brief = detail?.brief
  const text = [
    brief && section(brief.kind === 'criteria' ? 'Acceptance criteria' : 'Repro steps', richToText(brief.text)),
    brief?.info && section('System info', richToText(brief.info)),
    detail?.description && section('Description', richToText(detail.description)),
    section('Facts', facts.filter(Boolean).join('\n')),
    detail && section('Children', detail.children.map((c) => `- #${c.id} ${c.title ?? ''}`.trimEnd()).join('\n')),
    detail && section('Related', detail.related.map((r) => `- ${r.label} #${r.id} ${r.title ?? ''}`.trimEnd()).join('\n')),
    detail && section('Development', detail.dev.map((d) => `- ${d.label}: ${d.name}${d.url ? ` (${d.url})` : ''}`).join('\n')),
    detail && section('Attachments', detail.attachments.map((a) => `- ${a.name}`).join('\n')),
    section('Discussion', comments.map(commentText).join('\n\n')),
    detail && `Link: ${detail.url}`
  ]
  return {
    id: String(item.id),
    key: itemKey(item.id),
    title: item.title,
    kind: item.type.name,
    meta: [item.state.name, item.assignee?.name].filter(Boolean).join(' · '),
    text: text.filter(Boolean).join('\n\n'),
    url: detail?.url,
    path: itemPath(item.id)
  }
}

const commentText = (c: Comment) => `**${c.who?.name ?? 'Someone'}** (${c.at.slice(0, 10)}):\n${htmlToText(c.html)}`

export const commentItem = (item: ItemDetail, comment: Comment) => ({
  id: `${item.id}:${comment.id}`,
  title: `${comment.who?.name ?? 'Someone'} on #${item.id}`,
  kind: 'Comment',
  text: `${commentText(comment)}\n\nWork item: #${item.id} ${item.title}\nLink: ${item.url}`,
  url: item.url,
  path: `${itemPath(item.id)}?comment=${comment.id}`
})
