import type { ToolContext } from '@renshi/app-sdk/server'
import { tool } from '@renshi/server'
import { z } from 'zod'
import { CONFIRM_ABOVE, SET_ITEMS, agentSet, confirmAction, createSet, latestReview, reviewStep, sendReviewed, startAction, undoAction } from '../agent-sets'
import { accountPrefs, agentReply, draftOf, sendDraft, writeDraft } from '../compose'
import { accountIds } from '../imap'
import { foldersView, rowsOf } from '../lists'
import { accountsView } from '../mailboxes'
import { matching, threadsOf } from '../query'
import { threadAccount } from '../store'
import { conversationText } from '../server'
import { escapeHtml, htmlText, textHtml } from '../text'
import { BOXES, BOX_NAMES, type AccountId, type Action, type AgentAction, type AgentSet, type Box, type Draft, type ListQuery, type ListRow, type Place } from '../types'

/**
 * Mail's tools for the agent (`renshi.mcp.mail`), and the buttons of its pages in the chat (`visibility: ['app']`). The
 * agent finds and reads conversations, drafts replies into the mailbox's Drafts and changes them, files conversations;
 * it sends only when the user is asked each time. Recipients always come from the conversation, never from the agent.
 */

const THREAD = z.string().min(1).describe('A conversation’s thread id, as search_mail or list_conversations gives it')
const THREADS = z.array(THREAD).min(1).max(10_000)
const MAILBOX = z.string().optional().describe('One mailbox, by its address or id (list_mailboxes); every mailbox without it')

const chatOf = (context: ToolContext) => (context.caller.kind === 'agent' ? context.caller.chat : undefined)

/** A mailbox named by the agent: its id, by id or address. */
function mailboxOf(named: string | undefined): AccountId | undefined {
  if (!named?.trim()) return undefined
  const wanted = named.trim().toLowerCase()
  const views = accountsView()
  const found = views.find((v) => v.id === named.trim() || v.address.toLowerCase() === wanted)
  if (!found) throw new Error(`Mail has no mailbox "${named}": ${views.map((v) => v.address || v.id).join(', ')}.`)
  return found.id
}

/** Each mailbox's address, to name it beside a row when there are several; none with one. */
function addresses(): Map<AccountId, string> {
  return accountIds().length < 2 ? new Map() : new Map(accountsView().map((v) => [v.id, v.address]))
}

const day = (at: number) => (at ? new Date(at).toISOString().slice(0, 16).replace('T', ' ') : '')

function rowLine(row: Pick<ListRow, 'thread' | 'subject' | 'people' | 'snippet' | 'at' | 'unread'> & { account?: AccountId; draft?: boolean | string }, named: Map<AccountId, string>): string {
  const where = (row.account && named.get(row.account)) || ''
  const marks = [row.unread && 'unread', row.draft && 'has a draft'].filter(Boolean).join(', ')
  return `- ${row.thread} · ${day(row.at)} · ${row.people || 'nobody'} · ${row.subject || 'No subject'}${where ? ` · ${where}` : ''}${marks ? ` (${marks})` : ''}\n  ${row.snippet}`
}

/** The agent's text as the draft's HTML: plain text as paragraphs, or HTML kept to what a mail editor writes. */
export function agentHtml(body: string, format: 'text' | 'html' = 'text'): string {
  if (format === 'text') return textHtml(body.trim())
  const allowed = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'ul', 'ol', 'li', 'blockquote', 'div', 'span'])
  return body
    .replace(/<(script|style|iframe|object|embed|template|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?([a-z][a-z0-9]*)\b([^>]*)>/gi, (whole, name: string, attrs: string) => {
      const tag = name.toLowerCase()
      if (!allowed.has(tag)) return ''
      if (whole.startsWith('</')) return `</${tag}>`
      if (tag !== 'a') return `<${tag}>`
      const href = /\shref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs)
      const url = (href?.[2] ?? href?.[3] ?? '').trim()
      return /^(https?:|mailto:)/i.test(url) ? `<a href="${escapeHtml(url)}">` : '<a>'
    })
}

/** The place the agent named: a box (Inbox by default) or a folder, in one mailbox or all. */
function placeOf(input: { box?: Box; folder?: string; mailbox?: string }): Place {
  const account = mailboxOf(input.mailbox)
  const inside = input.folder ? { folder: input.folder } : { box: input.box ?? 'inbox' }
  return account === undefined ? inside : { ...inside, account }
}

const placeWords = (place: Place) => ('box' in place ? BOX_NAMES[place.box] : place.folder)

// ---- reading

export const list_mailboxes = tool({
  title: 'List the mailboxes',
  description: 'List the mailboxes in Mail: each one’s id, address, state (a refused password cannot send), whether it is the default for new messages, and its folders with their unread counts.',
  input: z.object({}),
  readOnly: true,
  run: () =>
    accountsView().map((v) => {
      const folders = foldersView(v.id)
      return { ...v, counts: folders.counts, folders: folders.own.map((f) => ({ path: f.path, name: f.name, unread: f.unread })) }
    }),
  forAgent: (boxes) => ({
    text: boxes.length
      ? boxes
          .map((b) =>
            [
              `## ${b.address || b.id} (id ${b.id})${b.default ? ', the default' : ''}`,
              `State: ${b.state}${b.line ? `: ${b.line}` : ''}${b.problem ? `. Last sync: ${b.problem.text}` : ''}`,
              `Inbox: ${b.counts.inbox ?? 0} unread. Drafts: ${b.counts.drafts ?? 0}.`,
              b.folders.length ? `Folders: ${b.folders.map((f) => `${f.path}${f.unread ? ` (${f.unread} unread)` : ''}`).join(', ')}` : ''
            ]
              .filter(Boolean)
              .join('\n')
          )
          .join('\n\n')
      : 'Mail has no mailbox yet: the user adds one in Mail’s Settings.'
  })
})

const searchInput = z.object({
  query: z.string().optional().describe('Words to find (on Gmail, Gmail’s own search: "from:acme invoice"); nothing lists the place'),
  mailbox: MAILBOX,
  box: z.enum(BOXES as [Box, ...Box[]]).optional().describe('Where to look: inbox (the default), starred, drafts, sent, archive, spam, trash'),
  folder: z.string().optional().describe('A folder of the mailbox by its path (list_mailboxes), instead of box'),
  unread: z.boolean().optional().describe('Only unread conversations'),
  everywhere: z.boolean().optional().describe('Every folder but Trash and Spam'),
  title: z.string().max(120).optional().describe('What the list is, in a few words for the user: "Unanswered from Meridian"')
})

export const search_mail = tool({
  title: 'Search mail',
  description: `Find conversations on the mail servers, the newest first. The user sees them as a list in the chat, which opens in Mail. Answers the count, the set's id and the first ${SET_ITEMS} conversations with their thread ids; list_conversations gives the rest.`,
  input: searchInput,
  readOnly: true,
  page: '/agent/list',
  untrusted: true,
  async run(input, context): Promise<AgentSet> {
    const place = placeOf(input)
    const query: ListQuery = { place, ...(input.unread && { unread: true }), ...(input.query?.trim() && { q: input.query.trim() }), ...(input.everywhere && { everywhere: true }) }
    const { messages, uncopied } = await matching(query, { copy: 200 })
    const threads = threadsOf(messages)
    const rows = rowsOf(threads.slice(0, SET_ITEMS).map((t) => t.thread))
    const title = input.title?.trim() || (query.q ? `“${query.q}” in ${placeWords(place)}` : `${query.unread ? 'Unread in ' : ''}${placeWords(place)}`)
    return createSet({
      kind: 'list',
      title,
      query,
      count: threads.length + uncopied,
      items: threads.slice(0, SET_ITEMS).map((t) => ({ account: t.account, thread: t.thread, row: rows.get(t.thread) })),
      chat: chatOf(context)
    })
  },
  forAgent: (set) => ({ text: setText(set), open: { label: 'Open in Mail', path: `/set/${set.id}` } })
})

function setText(set: AgentSet): string {
  const more = set.count > set.items.length ? `\nThe first ${set.items.length} below; list_conversations with set "${set.id}" and offset ${set.items.length} gives the next.` : ''
  const named = addresses()
  return `# ${set.title}\n${set.count} conversation${set.count === 1 ? '' : 's'} (set ${set.id}).${more}\n\n${set.items.map((i) => rowLine({ ...i, draft: i.draft }, named)).join('\n')}`
}

const placeSchema = z.union([
  z.object({ box: z.enum(BOXES as [Box, ...Box[]]), account: z.string().optional() }),
  z.object({ folder: z.string(), account: z.string().optional() })
])

const listInput = z.object({
  set: z.string().optional().describe('A set from search_mail: its conversations from offset'),
  threads: z.array(THREAD).max(10_000).optional().describe('Conversations by thread id'),
  query: z
    .object({ place: placeSchema, unread: z.boolean().optional(), q: z.string().optional(), everywhere: z.boolean().optional() })
    .optional()
    .describe('A list as Mail gives it with a selection or a search'),
  except: z.array(z.string()).max(10_000).optional().describe('Thread ids left out of the query'),
  offset: z.number().int().min(0).optional().describe('Where to start, 0 by default'),
  limit: z.number().int().min(1).max(200).optional().describe('How many, 50 by default')
})

export const list_conversations = tool({
  title: 'List conversations',
  description: 'List conversations of a set (search_mail), of thread ids, or of a selection or search Mail gave in the message (its query), from an offset: thread id, date, people, subject, snippet.',
  input: listInput,
  readOnly: true,
  untrusted: true,
  async run({ set, threads, query, except, offset = 0, limit = 50 }): Promise<{ total: number; offset: number; rows: ListRow[] }> {
    let all: string[]
    if (threads?.length) all = threads
    else {
      const from = set ? agentSet(set) : null
      if (set && !from) throw new Error(`Set ${set} is gone: search again.`)
      const asked = (from?.query ?? query) as ListQuery | undefined
      if (!asked) {
        if (from) all = from.items.map((i) => i.thread)
        else throw new Error('Name a set, thread ids or a query.')
      } else {
        const skip = new Set(except ?? [])
        all = threadsOf((await matching(asked, { copy: offset + limit + 200 })).messages)
          .map((t) => t.thread)
          .filter((t) => !skip.has(t))
      }
    }
    const page = all.slice(offset, offset + limit)
    const rows = rowsOf(page)
    return { total: all.length, offset, rows: page.flatMap((t) => rows.get(t) ?? []) }
  },
  forAgent: ({ total, offset, rows }) => {
    const named = addresses()
    const next = offset + rows.length < total ? ` The next: offset ${offset + rows.length}.` : ''
    const span = rows.length ? `${offset + 1} to ${offset + rows.length}` : 'none from here'
    return { text: `${total} conversation${total === 1 ? '' : 's'}; ${span}.${next}\n\n${rows.map((r) => rowLine(r, named)).join('\n')}` }
  }
})

export const read_conversation = tool({
  title: 'Read a conversation',
  description: 'Read one conversation whole: each message’s sender, recipients, date, attachments’ names and text.',
  input: z.object({ thread: THREAD }),
  readOnly: true,
  untrusted: true,
  async run({ thread }) {
    if (!threadAccount(thread)) throw new Error(`Mail has no conversation ${thread}: use a thread id from search_mail.`)
    return conversationText(thread, { box: 'inbox' })
  },
  forAgent: (c) => ({ text: c.text })
})

// ---- drafts and sending

const replyInput = z.object({
  title: z.string().max(120).optional().describe('What the batch is, for the user: "Replies to Meridian"'),
  replies: z
    .array(
      z.object({
        thread: THREAD,
        body: z.string().min(1).max(20_000).describe('The reply’s text only: no greeting line of headers, no signature (Mail adds it), no quote'),
        format: z.enum(['text', 'html']).optional().describe('text (blank lines between paragraphs, the default) or simple HTML'),
        replyAll: z.boolean().optional().describe('Answer everyone on the last message, not only its sender')
      })
    )
    .min(1)
    .max(SET_ITEMS)
})

export const draft_replies = tool({
  title: 'Draft replies',
  description:
    'Write replies to one or more conversations as drafts in each mailbox’s Drafts (never sent). Each answers the conversation’s last message from the mailbox it came to; the recipients come from the conversation. The user reviews them in the chat one at a time, edits, sends or skips them. Call it once for a whole batch.',
  input: replyInput,
  page: '/agent/review',
  async run({ title, replies }, context): Promise<AgentSet & { failed?: { thread: string; error: string }[] }> {
    const unknown = replies.filter((r) => !threadAccount(r.thread)).map((r) => r.thread)
    if (unknown.length) throw new Error(`Mail has no conversation ${unknown.join(', ')}: use thread ids from search_mail.`)
    const items: { account: AccountId; thread: string; draft: string }[] = []
    const failed: { thread: string; error: string }[] = []
    for (const reply of replies) {
      try {
        const draft = await agentReply(reply.thread, agentHtml(reply.body, reply.format), { all: reply.replyAll })
        items.push({ account: draft.account, thread: reply.thread, draft: draft.id })
      } catch (err) {
        failed.push({ thread: reply.thread, error: err instanceof Error ? err.message : String(err) })
      }
    }
    if (!items.length) throw new Error(failed.map((f) => `${f.thread}: ${f.error}`).join('\n'))
    const set = createSet({ kind: 'review', title: title?.trim() || `${items.length} repl${items.length === 1 ? 'y' : 'ies'} to review`, count: items.length, items, chat: chatOf(context) })
    return failed.length ? { ...set, failed } : set
  },
  forAgent: (set) => ({
    text: [
      `${set.items.length} draft${set.items.length === 1 ? '' : 's'} in Drafts, set ${set.id}: the user reviews them in the chat. Do not send them; say in one line that they are ready.`,
      ...set.items.map((i) => `- ${i.thread}: draft ${i.draft}, revision ${i.draft ? (draftOf(i.draft)?.revision ?? 1) : '-'}`),
      ...(set.failed ?? []).map((f) => `- ${f.thread}: not drafted, ${f.error}`)
    ].join('\n'),
    open: { label: 'Open in Mail', path: `/set/${set.id}` }
  })
})

export const update_draft = tool({
  title: 'Change a draft',
  description:
    'Change the text or subject of a draft (the recipients stay): when the user asks to change a reply. Give the whole new text, without the signature; the review shows the change to the user, who keeps or reverts it. Name the revision you read (review_status): a draft the user changed since is refused.',
  input: z.object({
    draft: z.string().min(1).describe('The draft’s id (draft_replies, review_status)'),
    body: z.string().min(1).max(20_000).optional().describe('The new text, whole, without signature'),
    format: z.enum(['text', 'html']).optional(),
    subject: z.string().max(500).optional(),
    revision: z.number().int().min(1).optional().describe('The revision the change is made on')
  }),
  async run({ draft, body, format, subject, revision }) {
    const before = draftOf(draft)
    if (!before) throw new Error('This draft is no longer here: it was sent or discarded.')
    if (body === undefined && subject === undefined) throw new Error('Give the new body or subject.')
    const { signature } = accountPrefs(before.account)
    const sign = signature.trim() ? `<p></p><p class="signature">${escapeHtml(signature.trim()).replace(/\n/g, '<br>')}</p>` : ''
    return writeDraft(draft, { ...(body !== undefined && { html: `${agentHtml(body, format)}${sign}` }), ...(subject !== undefined && { subject }) }, { by: 'agent', revision })
  },
  forAgent: (d) => ({ text: `Draft ${d.id} is at revision ${d.revision}: the user sees the change in the review.` })
})

export const send_draft = tool({
  title: 'Send a draft',
  description: 'Send a draft. Only when the user asked in words to send it: they are asked each time. Replies under review are sent by the user from the review.',
  input: z.object({ draft: z.string().min(1) }),
  asks: 'always',
  run: async ({ draft }) => sendDraft(draft),
  forAgent: (sent) => ({ text: `${sent.said}.` })
})

export const review_status = tool({
  title: 'Where the review is',
  description: 'Where a reply review stands (the chat’s latest without a set): each conversation sent, kept, skipped, archived or open, with its draft, revision, who wrote it last, and its text now.',
  input: z.object({ set: z.string().optional() }),
  readOnly: true,
  run: ({ set }, context): AgentSet => {
    const found = set ? agentSet(set) : latestReview(chatOf(context))
    if (!found) throw new Error(set ? `Set ${set} is gone.` : 'This chat has no reply review.')
    return found
  },
  forAgent: (set) => {
    const counts = new Map<string, number>()
    for (const i of set.items) counts.set(i.state, (counts.get(i.state) ?? 0) + 1)
    const lines = set.items.map((i, n) => {
      const d = i.draft ? draftOf(i.draft) : undefined
      const text = d ? htmlText(d.html).slice(0, 2000) : ''
      return `## ${n + 1}. ${i.thread}: ${i.state}${i.gone ? ', no longer in the mailbox' : ''}\n${d ? `Draft ${d.id}, revision ${d.revision}, last written by ${d.by === 'agent' ? 'you' : 'the user'}.\n${text}` : 'No draft.'}`
    })
    return { text: `# ${set.title} (set ${set.id})\n${[...counts].map(([s, n]) => `${n} ${s}`).join(' · ')}\n\n${lines.join('\n\n')}` }
  }
})

// ---- filing

/** An action of the agent: over CONFIRM_ABOVE conversations and not asked, it waits for the user's Confirm. */
function filing(action: Action, threads: string[], context: ToolContext): Promise<AgentAction> {
  const pending = context.caller.kind === 'agent' && new Set(threads).size > CONFIRM_ABOVE && !context.asked
  return startAction(action, threads, { pending, chat: chatOf(context) })
}

const actionText = (a: AgentAction) => ({
  text:
    a.state === 'pending'
      ? `Waiting for the user: the card in the chat asks to confirm it on ${a.count} conversations (action ${a.id}). Do not call it again; you are told what they chose.`
      : `${a.said ?? 'Done'} (action ${a.id}; the user can undo it from the card).`
})

const ACTION_PAGE = '/agent/action'

export const archive = tool({
  title: 'Archive',
  description: `Archive conversations: out of the inbox, kept in Archive. Over ${CONFIRM_ABOVE} conversations, the user confirms it in the chat first.`,
  input: z.object({ threads: THREADS }),
  page: ACTION_PAGE,
  run: ({ threads }, context) => filing({ kind: 'archive' }, threads, context),
  forAgent: actionText
})

export const move = tool({
  title: 'Move',
  description: `Move conversations to a folder of their mailbox (its path, list_mailboxes). Over ${CONFIRM_ABOVE} conversations, the user confirms it in the chat first.`,
  input: z.object({ threads: THREADS, folder: z.string().min(1) }),
  page: ACTION_PAGE,
  run: ({ threads, folder }, context) => filing({ kind: 'move', folder }, threads, context),
  forAgent: actionText
})

export const label = tool({
  title: 'Label',
  description: `Put conversations in a folder too, leaving them where they are (a label on Gmail). Over ${CONFIRM_ABOVE} conversations, the user confirms it in the chat first.`,
  input: z.object({ threads: THREADS, folder: z.string().min(1) }),
  page: ACTION_PAGE,
  run: ({ threads, folder }, context) => filing({ kind: 'label', folder }, threads, context),
  forAgent: actionText
})

export const mark_read = tool({
  title: 'Mark as read',
  description: `Mark conversations as read, or unread with read: false. Over ${CONFIRM_ABOVE} conversations, the user confirms it in the chat first.`,
  input: z.object({ threads: THREADS, read: z.boolean().optional() }),
  page: ACTION_PAGE,
  run: ({ threads, read }, context) => filing({ kind: 'read', read: read ?? true }, threads, context),
  forAgent: actionText
})

export const star = tool({
  title: 'Star',
  description: `Star conversations, or take their star off with star: false. Over ${CONFIRM_ABOVE} conversations, the user confirms it in the chat first.`,
  input: z.object({ threads: THREADS, star: z.boolean().optional() }),
  page: ACTION_PAGE,
  run: ({ threads, star: on }, context) => filing({ kind: 'star', star: on ?? true }, threads, context),
  forAgent: actionText
})

// ---- the pages' buttons (never listed to the agent)

const ACTION = z.string().min(1)

export const confirm_action = tool({
  description: 'The Confirm card’s buttons: do the pending action (confirm: true), or cancel it (confirm: false).',
  input: z.object({ action: ACTION, confirm: z.boolean().optional(), cancel: z.boolean().optional() }),
  visibility: ['app'],
  run: ({ action, confirm, cancel }) => confirmAction(action, cancel === true || confirm === false)
})

export const undo_action = tool({
  description: 'Undo an action the agent did.',
  input: z.object({ action: ACTION }),
  visibility: ['app'],
  run: ({ action }) => undoAction(action)
})

export const review_step = tool({
  description: 'A step of the reply review on one conversation: skip it (its draft stays), keep the draft, archive it, revert the agent’s last change.',
  input: z.object({ set: z.string().min(1), thread: THREAD, step: z.enum(['skip', 'keep', 'archive', 'revert']) }),
  visibility: ['app'],
  run: ({ set, thread, step }) => reviewStep(set, thread, step)
})

export const send_reviewed = tool({
  description: 'Send the draft of one conversation of the review (the user pressed Send), saved first as the page has it.',
  input: z.object({
    set: z.string().min(1),
    thread: THREAD,
    draft: z.union([z.string(), z.looseObject({ id: z.string() })]).optional().describe('The draft as edited on the page (saved first), or its id')
  }),
  visibility: ['app'],
  run: ({ set, thread, draft }) => sendReviewed(set, thread, typeof draft === 'object' ? (draft as unknown as Draft) : undefined)
})
