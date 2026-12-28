import { isoOf } from './time'
import type { ActivityItem, Attachment, Change, Partner } from './types'

/**
 * Odoo's chatter (`mail.message` on a task) as the app's Activity: comments (note, message to followers, email
 * received), history in plain words, to-dos marked done. Automatic notices without text are left out.
 *
 * Tracked changes: an ordinary user may not read `mail.tracking.value` on any version. Odoo 17 gives them through
 * `mail.message.message_format` (public); on 18 and 19 only an administrator's key reads them (no public method or route
 * gives them to a key), and others get the change's kind, its subtype, without its values ("Lena Fischer changed the
 * stage"). A change of no kind of its own (Odoo files it as a Note: assignees, deadline, priority…) then says nothing
 * and is left out. From saas~19.3 the changes are written in the message's body (`message_type = 'tracking'`), which
 * anyone who may read the task reads.
 */

export interface RawMessage {
  id: number
  body: string | false
  author_id: [number, string] | false
  date: string
  message_type: string
  subtype_id: [number, string] | false
  partner_ids: number[]
  attachment_ids: number[]
  mail_activity_type_id: [number, string] | false
  email_from?: string | false
}

/** One tracked change as read from Odoo (`mail.tracking.value`, 17's `message_format`, or 19.3's body). */
export interface RawTracking {
  /** Odoo's field name when known (`stage_id`). */
  field?: string
  /** "Stage". */
  label: string
  from?: string
  to?: string
}

export interface Context {
  /** Subtypes that are internal (Note): a comment of one is a note. */
  internal: Set<number>
  /** Tracked changes by message id; absent = not readable with this key. */
  trackings?: Map<number, RawTracking[]>
  attachments: Map<number, Attachment>
  authors: Map<number, Partner>
}

/** HTML as one line of plain text. */
export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

/**
 * The tracked changes written in a message's body, as saas~19.3 does (no `mail.tracking.value` any more): a line
 * `old → <b>new</b> <i>(Label)</i>` per change, "None" for no value, `<em>Company: </em>` before a company's own.
 */
export function trackingsInBody(html: string): RawTracking[] {
  const line = /(?<=^|>)(?:<em>[^<]*<\/em>)?([^<]*?)\s*(?:→|&rarr;|&#8594;)\s*<b>([^<]*)<\/b>\s*<i>\(([^<]*)\)<\/i>/g
  const value = (v: string) => (plainText(v) === 'None' ? undefined : plainText(v) || undefined)
  return [...html.matchAll(line)].map(([, from, to, label]) => ({ label: plainText(label), from: value(from), to: value(to) }))
}

/** "Lena Fischer moved this from Development to Review", "… set the deadline to 12/10". */
export function changeLine(name: string, c: Change): string {
  const what = c.label.toLowerCase()
  if (c.field === 'stage_id' && c.from && c.to) return `${name} moved this from ${c.from} to ${c.to}`
  if (c.field === 'stage_id' && c.to) return `${name} moved this to ${c.to}`
  if (c.field === 'user_ids') return c.to ? `${name} set the assignees to ${c.to}` : `${name} removed the assignees`
  if (c.to && c.from) return `${name} changed the ${what} from ${c.from} to ${c.to}`
  if (c.to) return `${name} set the ${what} to ${c.to}`
  return `${name} removed the ${what}`
}

/** A task's subtypes as what the person did (Odoo 17 spells it "Task Canceled"). */
const DID: Record<string, string> = {
  'Task Created': 'created the task',
  'Stage Changed': 'changed the stage',
  'Task In Progress': 'set the task in progress',
  'Changes Requested': 'requested changes',
  'Task Approved': 'approved the task',
  'Task Canceled': 'cancelled the task',
  'Task Cancelled': 'cancelled the task',
  'Task Done': 'marked the task done',
  'Task Waiting': 'set the task waiting',
  'Task Rating': 'rated the task'
}

export function toActivity(m: RawMessage, ctx: Context): ActivityItem[] {
  const author = m.author_id ? (ctx.authors.get(m.author_id[0]) ?? { id: m.author_id[0], name: m.author_id[1], external: false }) : null
  const name = author?.name ?? 'Someone'
  const at = isoOf(m.date)
  const html = typeof m.body === 'string' ? m.body : ''
  const said = plainText(html)
  const attachments = m.attachment_ids.flatMap((id) => ctx.attachments.get(id) ?? [])

  if (m.message_type === 'comment' || m.message_type === 'email' || m.message_type === 'email_outgoing') {
    if (!said && !attachments.length) return []
    const as = m.message_type === 'comment' ? (m.subtype_id && ctx.internal.has(m.subtype_id[0]) ? 'note' : 'message') : 'email'
    return [{ kind: 'comment', id: m.id, who: author, at, as, body: html, partners: m.partner_ids, attachments }]
  }

  if (m.mail_activity_type_id) {
    // Odoo writes "<type> done" with the summary and the feedback in the body.
    return [{ kind: 'todo-done', id: m.id, who: author, at, text: `${name} marked the to-do ${m.mail_activity_type_id[1]} as done`, ...(said && { body: html }) }]
  }

  const tracked = ctx.trackings?.get(m.id) ?? []
  if (tracked.length) {
    const changes: Change[] = tracked.map((t) => ({ field: t.field ?? '', label: t.label, ...(t.from && { from: t.from }), ...(t.to && { to: t.to }) }))
    return [{ kind: 'history', id: m.id, who: author, at, changes, text: changes.map((c) => changeLine(name, c)).join('. ') }]
  }
  // A change whose values this key may not read: its kind only, and nothing for one of no kind (a Note).
  if (!said && !ctx.trackings && m.subtype_id && m.message_type === 'notification') {
    if (ctx.internal.has(m.subtype_id[0])) return []
    const did = DID[m.subtype_id[1]]
    return [{ kind: 'history', id: m.id, who: author, at, changes: [], text: did ? `${name} ${did}` : `${name}: ${m.subtype_id[1]}` }]
  }
  // Automatic notices: under All only when they carry text.
  if (said && m.message_type !== 'user_notification') return [{ kind: 'history', id: m.id, who: author, at, changes: [], text: said }]
  return []
}
