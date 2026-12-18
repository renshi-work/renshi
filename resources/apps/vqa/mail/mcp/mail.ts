import type { ToolContext } from '@renshi/app-sdk/server'
import { tool } from '@renshi/server'
import { z } from 'zod'
import { checkThreads } from '../actions'
import { CONFIRM_ABOVE, SET_ITEMS, agentAction as agentActionOf, agentSet, confirmAction, createSet, latestReview, reviewStep, sendReviewed, startAction, underReview, undoAction, undoSendReviewed } from '../agent-sets'
import { agentReply, draftOf, draftPictures, pictureOf, prefs, sendDraft, writeDraft } from '../compose'
import { accountIds } from '../imap'
import { foldersView, rowsOf } from '../lists'
import { accountsView } from '../mailboxes'
import { matching, threadsOf } from '../query'
import { threadAccount } from '../store'
import { body, conversation, conversationText } from '../server'
import { signatureBlockHtml, splitSignatureBlock, v1SignatureOf } from '../signature'
import { cidUrl, escapeHtml, htmlText, mailHtml, pictureCids, textHtml } from '../text'
import { BOXES, BOX_NAMES, mailboxLabel, mailboxTitle, type AccountId, type Action, type AgentAction, type AgentSet, type Box, type Draft, type ListQuery, type ListRow, type Place } from '../types'

/**
 * Mail's tools for the agent (`renshi.mcp.mail`), and the buttons of its pages in the chat (`visibility: ['app']`). The
 * agent finds and reads conversations, drafts replies into the mailbox's Drafts and changes them, files conversations;
 * it sends only when the user is asked each time. Recipients always come from the conversation, never from the agent.
 */

const THREAD = z.string().min(1).describe('A conversation’s thread id, as search_mail or list_conversations gives it')
const THREADS = z.array(THREAD).min(1).max(10_000)
const MAILBOX = z.string().optional().describe('One mailbox, by its address, id or name (list_mailboxes); every mailbox without it')

const chatOf = (context: ToolContext) => (context.caller.kind === 'agent' ? context.caller.chat : undefined)

/** A mailbox named by the agent: its id, by id or address, else by its name in Mail when one mailbox alone has it. */
function mailboxOf(named: string | undefined): AccountId | undefined {
  if (!named?.trim()) return undefined
  const wanted = named.trim().toLowerCase()
  const views = accountsView()
  const found = views.find((v) => v.id === named.trim() || v.address.toLowerCase() === wanted)
  if (found) return found.id
  const called = views.filter((v) => v.mailboxName?.toLowerCase() === wanted)
  if (called.length === 1) return called[0].id
  const all = views.map((v) => mailboxTitle(v) || v.id).join(', ')
  throw new Error(called.length ? `Several mailboxes are called "${named}": name one by its address (${all}).` : `Mail has no mailbox "${named}": ${all}.`)
}

/** Each mailbox's name in Mail, else its address, to name it beside a row when there are several; none with one. */
function mailboxNames(): Map<AccountId, string> {
  return accountIds().length < 2 ? new Map() : new Map(accountsView().map((v) => [v.id, mailboxLabel(v)]))
}

const day = (at: number) => (at ? new Date(at).toISOString().slice(0, 16).replace('T', ' ') : '')
/** A moment to the second, as the agent reads it: "2026-12-18 14:02:31 UTC". */
const moment = (at: number) => `${new Date(at).toISOString().slice(0, 19).replace('T', ' ')} UTC`

/** What the agent is told of a draft being sent: it goes at its time unless the user undoes it in Mail. */
const heldText = (sendAt: number) => `being sent: it goes at ${moment(sendAt)} unless the user undoes it in Mail (you cannot undo it)`

function rowLine(row: Pick<ListRow, 'thread' | 'subject' | 'people' | 'snippet' | 'at' | 'unread'> & { account?: AccountId; draft?: boolean | string }, named: Map<AccountId, string>): string {
  const where = (row.account && named.get(row.account)) || ''
  const marks = [row.unread && 'unread', row.draft && 'has a draft'].filter(Boolean).join(', ')
  return `- ${row.thread} · ${day(row.at)} · ${row.people || 'nobody'} · ${row.subject || 'No subject'}${where ? ` · ${where}` : ''}${marks ? ` (${marks})` : ''}\n  ${row.snippet}`
}

/**
 * The agent's text as the draft's HTML: plain text as paragraphs, or HTML read down to what the mail editor keeps
 * (`mailHtml`). `pictures`: the Content-IDs of the draft's own pictures, which its HTML may keep where they go; it adds
 * none.
 */
export function agentHtml(body: string, format: 'text' | 'html' = 'text', pictures?: ReadonlySet<string>): string {
  return format === 'text' ? textHtml(body.trim()) : mailHtml(body, { pictures })
}

/** A draft's text as the agent reads and writes it: without its signature block, or v1's signature (Mail keeps either after it). */
export function draftWords(html: string): string {
  const { before, after, block } = splitSignatureBlock(html)
  if (block) return before + after
  const v1 = v1SignatureOf(html)
  return v1 ? html.slice(0, html.trimEnd().length - v1.length) : html
}

/** How the agent keeps a draft's pictures in its new text: each one's tag, to write where it goes in an html body. */
function picturesLine(d: Draft): string {
  const own = draftPictures(d.id)
  const shown = pictureCids(draftWords(d.html)).filter((cid) => own.has(cid))
  if (!shown.length) return ''
  const tags = shown.map((cid) => `<img src="${escapeHtml(cidUrl(cid))}">`).join(' ')
  return `\nIts pictures, shown above as [image: …]: a new text keeps one only with format html and its tag where it goes (${tags}); left out, it is no longer sent.`
}

/** The place the agent named: a box (Inbox by default) or a folder, in one mailbox or all. */
function placeOf(input: { box?: Box; folder?: string; mailbox?: string }): Place {
  const account = mailboxOf(input.mailbox)
  const inside = input.folder ? { folder: input.folder } : { box: input.box ?? 'inbox' }
  return account === undefined ? inside : { ...inside, account }
}

const placeWords = (place: Place) => ('box' in place ? BOX_NAMES[place.box] : place.folder)

/** What the agent restates to send a draft (`send_draft`): its revision, every recipient, its subject. */
function draftFacts(d: Draft): string {
  const list = (people: Draft['to']) => people.map((p) => p.address).join(', ')
  const to = [`to ${list(d.to) || 'nobody'}`, d.cc.length && `cc ${list(d.cc)}`, d.bcc.length && `bcc ${list(d.bcc)}`].filter(Boolean).join('; ')
  const state = d.sendAt != null ? `; ${heldText(d.sendAt)}` : d.sendError ? `; its last send failed: ${d.sendError}` : ''
  return `draft ${d.id}, revision ${d.revision ?? 1}, ${to}, subject “${d.subject}”${state}`
}

// ---- reading

export const list_mailboxes = tool({
  title: 'List the mailboxes',
  description: 'List the mailboxes in Mail: each one’s id, address, the name the user gave it in Mail (“Work”), state (a refused password cannot send), whether it is the default for new messages, and its folders with their unread counts.',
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
              `## ${b.mailboxName ? `${b.mailboxName}: ` : ''}${b.address || b.id} (id ${b.id})${b.default ? ', the default' : ''}`,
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
  const named = mailboxNames()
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
    const named = mailboxNames()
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
      ...set.items.map((i) => {
        const d = i.draft ? draftOf(i.draft) : undefined
        return `- ${i.thread}: ${d ? draftFacts(d) : `draft ${i.draft ?? '-'}`}`
      }),
      ...(set.failed ?? []).map((f) => `- ${f.thread}: not drafted, ${f.error}`)
    ].join('\n'),
    open: { label: 'Open in Mail', path: `/set/${set.id}` }
  })
})

export const update_draft = tool({
  title: 'Change a draft',
  description:
    'Change the text or subject of a draft (the recipients stay): when the user asks to change a reply. Give the whole new text, without the signature (the draft keeps its own after your text); the review shows the change to the user, who keeps or reverts it. Name the revision you read (review_status): a draft changed since, by the user too, is refused; read it again and make the change on its text now. You cannot add pictures; the user’s stay only where an html body keeps their <img> tags as review_status gives them.',
  input: z.object({
    draft: z.string().min(1).describe('The draft’s id (draft_replies, review_status)'),
    body: z.string().min(1).max(20_000).optional().describe('The new text, whole, without signature'),
    format: z.enum(['text', 'html']).optional(),
    subject: z.string().max(500).optional(),
    revision: z.number().int().min(1).describe('The revision the change is made on, as review_status gives it')
  }),
  async run({ draft, body, format, subject, revision }) {
    const before = draftOf(draft)
    if (!before) throw new Error('This draft is no longer here: it was sent or discarded.')
    if (body === undefined && subject === undefined) throw new Error('Give the new body or subject.')
    // The draft's signature block stays after the new text, as it was (`mailHtml` would drop it), or a draft from before
    // the blocks its v1 `<p class="signature">`; the user's pictures stay only where the new text keeps their tags
    // (review_status gives them); it adds none.
    const { block } = splitSignatureBlock(before.html)
    const signature = block ? signatureBlockHtml(block.id, block.name, block.inner) : v1SignatureOf(before.html)
    return writeDraft(draft, { ...(body !== undefined && { html: `${agentHtml(body, format, draftPictures(draft))}${signature}` }), ...(subject !== undefined && { subject }) }, { by: 'agent', revision })
  },
  forAgent: (d) => ({ text: `Now ${draftFacts(d)}: the user sees the change in the review.` })
})

export const send_draft = tool({
  title: 'Send a draft',
  description:
    'Send a draft. Only when the user asked in words to send it: they are asked each time, shown what you restate here. Restate the draft as review_status or draft_replies gives it: every recipient (To, Cc and Bcc), the subject and the revision; a draft that differs in any of them is refused. A reply still open in a review is sent by the user from the review. It is held a few seconds before it goes, for the user to undo it in Mail; you cannot undo it.',
  input: z.object({
    draft: z.string().min(1).describe('The draft’s id'),
    to: z.array(z.string().min(1)).min(1).describe('Every recipient’s address, To, Cc and Bcc, as the draft has them'),
    subject: z.string().describe('The draft’s subject, as it is'),
    revision: z.number().int().min(1).describe('The draft’s revision, as review_status gives it')
  }),
  asks: 'always',
  run: async ({ draft, to, subject, revision }) => {
    if (underReview(draft)) throw new Error('This reply is open in the review in the chat: the user sends it from there.')
    return sendDraft(draft, { revision, to, subject })
  },
  forAgent: (held) => ({ text: `Held for ${held.seconds} s: it goes at ${moment(held.sendAt)} unless the user undoes it in Mail. You cannot undo it; review_status says when it went.` })
})

export const review_status = tool({
  title: 'Where the review is',
  description: 'Where a reply review stands (the chat’s latest without a set): each conversation sent, sending (held for the user’s Undo), kept, skipped, archived or open, with its draft, revision, who wrote it last, and its text now.',
  input: z.object({ set: z.string().optional() }),
  readOnly: true,
  run: ({ set }, context): AgentSet => {
    const found = set ? agentSet(set) : latestReview(chatOf(context))
    if (!found) throw new Error(set ? `Set ${set} is gone.` : 'This chat has no reply review.')
    return found
  },
  forAgent: (set) => {
    // A reply held for Undo is counted as its line says it: sending, not open.
    const stateOf = (i: AgentSet['items'][number]) => (i.state !== 'sent' && i.sendAt != null ? 'sending' : i.state)
    const counts = new Map<string, number>()
    for (const i of set.items) counts.set(stateOf(i), (counts.get(stateOf(i)) ?? 0) + 1)
    const lines = set.items.map((i, n) => {
      const d = i.draft ? draftOf(i.draft) : undefined
      const text = d ? htmlText(draftWords(d.html)).slice(0, 2000) : ''
      const state = stateOf(i)
      return `## ${n + 1}. ${i.thread}: ${state}${i.gone ? ', no longer in the mailbox' : ''}\n${d ? `The ${draftFacts(d)}, last written by ${d.by === 'agent' ? 'you' : 'the user'}.\n${text}${picturesLine(d)}` : 'No draft.'}`
    })
    return { text: `# ${set.title} (set ${set.id})\n${[...counts].map(([s, n]) => `${n} ${s}`).join(' · ')}\n\n${lines.join('\n\n')}` }
  }
})

// ---- filing

/**
 * An action of the agent: over CONFIRM_ABOVE conversations and not asked, it waits for the user's Confirm. `from`: where
 * archive, move and label take the conversations from (the Inbox by default); their copies elsewhere stay.
 */
async function filing(action: Action, threads: string[], context: ToolContext, from?: Place): Promise<AgentAction> {
  checkThreads(threads, action, from)
  const pending = context.caller.kind === 'agent' && new Set(threads).size > CONFIRM_ABOVE && !context.asked
  return startAction(action, threads, { pending, chat: chatOf(context), ...(from && { from }) })
}

/** Where archive, move and label take conversations from (`from`): a box or folder, the Inbox without either. */
const FROM = {
  box: z.enum(BOXES as [Box, ...Box[]]).optional().describe('A box they are in, as search_mail looked: inbox (the default), archive, starred…'),
  folder: z.string().optional().describe('Or a folder they are in, by its path')
}
const fromOf = ({ box, folder }: { box?: Box; folder?: string }): Place | undefined => (folder ? { folder } : box ? { box } : undefined)

const actionText = (a: AgentAction) => ({
  text:
    a.state === 'pending'
      ? `Waiting for the user: the card in the chat asks to confirm it on ${a.count} conversations (action ${a.id}). Do not call it again; you are told what they chose.`
      : `${a.said ?? 'Done'} (action ${a.id}; the user can undo it from the card).`
})

const ACTION_PAGE = '/agent/action'

export const archive = tool({
  title: 'Archive',
  description: `Archive conversations: out of the Inbox (or of \`from\`), kept in Archive; their copies in other folders (Gmail labels) stay. Over ${CONFIRM_ABOVE} conversations, the user confirms it in the chat first.`,
  input: z.object({ threads: THREADS, from: z.object(FROM).optional() }),
  page: ACTION_PAGE,
  run: ({ threads, from }, context) => filing({ kind: 'archive' }, threads, context, from && fromOf(from)),
  forAgent: actionText
})

export const move = tool({
  title: 'Move',
  description: `Move conversations from the Inbox (or from \`from\`, where search_mail found them) to a folder of their mailbox (its path, list_mailboxes); their copies in other folders stay. Over ${CONFIRM_ABOVE} conversations, the user confirms it in the chat first.`,
  input: z.object({ threads: THREADS, folder: z.string().min(1).describe('The folder to move them to, by its path'), from: z.object(FROM).optional() }),
  page: ACTION_PAGE,
  run: ({ threads, folder, from }, context) => filing({ kind: 'move', folder }, threads, context, from && fromOf(from)),
  forAgent: actionText
})

export const label = tool({
  title: 'Label',
  description: `Put conversations of the Inbox (or of \`from\`) in a folder too, leaving them where they are (a label on Gmail). Over ${CONFIRM_ABOVE} conversations, the user confirms it in the chat first.`,
  input: z.object({ threads: THREADS, folder: z.string().min(1).describe('The folder to add them to, by its path'), from: z.object(FROM).optional() }),
  page: ACTION_PAGE,
  run: ({ threads, folder, from }, context) => filing({ kind: 'label', folder }, threads, context, from && fromOf(from)),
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

// ---- the pages' reads (never listed to the agent): `readOnly`, so a page shown in a chat reads them without a press

const PAGE_READ: { readOnly: true; visibility: ('model' | 'app')[] } = { readOnly: true, visibility: ['app'] }
const ACTION_ID = z.string().min(1)

export const page_set = tool({
  ...PAGE_READ,
  description: 'A set as its pages show it, each conversation as it is now; null once it expired.',
  input: z.object({ set: z.string().min(1) }),
  run: ({ set }) => agentSet(set)
})

export const page_action = tool({
  ...PAGE_READ,
  description: 'An action of the agent as its Confirm card shows it.',
  input: z.object({ action: ACTION_ID }),
  run: ({ action }) => agentActionOf(action)
})

export const page_draft = tool({
  ...PAGE_READ,
  description: 'A draft as it is saved now; null once sent or discarded.',
  input: z.object({ draft: z.string().min(1) }),
  run: ({ draft }) => draftOf(draft) ?? null
})

export const page_conversation = tool({
  ...PAGE_READ,
  description: 'A conversation as Mail shows it (the reply review folds it).',
  input: z.object({ thread: THREAD, place: placeSchema }),
  run: ({ thread, place }) => conversation(thread, place as Place)
})

export const page_body = tool({
  ...PAGE_READ,
  description: 'A message’s body (fetched once, then kept).',
  input: z.object({ message: z.number().int() }),
  run: ({ message }) => body(message)
})

export const page_picture = tool({
  ...PAGE_READ,
  description: 'A picture of a draft’s text as the editor shows it (a data: address), by its cid: address; empty for any other.',
  input: z.object({ draft: z.string().min(1), src: z.string().max(2000) }),
  run: ({ draft, src }) => pictureOf(draft, src)
})

export const page_mailboxes = tool({
  ...PAGE_READ,
  description: 'Every mailbox as the pages show it.',
  input: z.object({}),
  run: () => accountsView()
})

export const page_prefs = tool({
  ...PAGE_READ,
  description: 'Mail’s settings as the pages read them (remote images, names, signatures).',
  input: z.object({}),
  run: () => prefs()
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
  description: 'A step of the reply review on one conversation: skip it (its draft stays), keep the draft, archive it (answering its Undo token), revert the agent’s last change, or reopen it (its archive undone).',
  input: z.object({ set: z.string().min(1), thread: THREAD, step: z.enum(['skip', 'keep', 'archive', 'revert', 'reopen']) }),
  visibility: ['app'],
  run: ({ set, thread, step }) => reviewStep(set, thread, step)
})

export const send_reviewed = tool({
  description: 'Send the draft of one conversation of the review (the user pressed Send), saved first as the page has it, if it is still the revision the review shows.',
  input: z.object({
    set: z.string().min(1),
    thread: THREAD,
    draft: z.union([z.string(), z.looseObject({ id: z.string() })]).optional().describe('The draft as edited on the page (saved first), or its id'),
    revision: z.number().int().min(1).describe('The revision the review shows')
  }),
  visibility: ['app'],
  run: ({ set, thread, draft, revision }) => sendReviewed(set, thread, revision, typeof draft === 'object' ? (draft as unknown as Draft) : undefined)
})

export const undo_send = tool({
  description: 'Undo of a reply of the review being sent (the user pressed Undo): its draft back as it was, open again.',
  input: z.object({ set: z.string().min(1), thread: THREAD }),
  visibility: ['app'],
  run: async ({ set, thread }) => undoSendReviewed(set, thread)
})
