import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  toast
} from '@renshi/ui'
import { attachToChat, draggable, openUrl, useChatOnScreen, useStored } from '@renshi/app'
import { format, isToday } from 'date-fns'
import { CopyIcon, ExternalLinkIcon, LinkIcon, MessageSquareIcon, MoreHorizontalIcon, PaperclipIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { adfLines, adfToMarkdown, shorten, textToAdf } from './adf'
import { AdfView } from './adf-view'
import { jira } from './data'
import { commentItem } from './items'
import { asJiraError, PersonMark, Said, when } from './parts'
import { useApp } from './shared'
import type { Activity, Adf, JiraError, Person, TicketDetail } from './types'

/**
 * A ticket's activity, as in Jira: All, Comments or History, newest first, the comment box on top. Replies sit under
 * their comment, oldest first, one level deep. Jira's API has no replies: one made here is an ordinary comment that
 * names and quotes what it answers, and notes its thread in a comment property (data.ts `threads`).
 */

type Comment = Extract<Activity, { kind: 'comment' }>
type Change = Extract<Activity, { kind: 'change' }>
type Tab = 'all' | 'comments' | 'history'
/** A whole document, as Jira takes one. */
type Doc = Adf & { version: number }

/** The thread of each comment read so far ('' = none), for every ticket: a page opened again draws its threads at once. */
const parents = new Map<string, string>()
/** What is being written, by ticket and box: going to another ticket and back keeps it. */
const drafts = new Map<string, string>()

/** What is open: the comment box, a reply under a thread, or a comment being edited. */
type Open = { kind: 'new' } | { kind: 'reply'; to: Comment; thread: string } | { kind: 'edit'; comment: Comment }
const draftKey = (ticket: string, open: Open) => `${ticket}:${open.kind === 'new' ? 'new' : open.kind === 'reply' ? `reply:${open.to.id}` : `edit:${open.comment.id}`}`

export function ActivitySection({ ticket, marked, reload }: { ticket: TicketDetail; marked: string | null; reload: () => void }) {
  const { me } = useApp()
  const [chosen, setChosen] = useStored<Tab>('activity', 'comments')
  // A comment the page was opened on is a comment, whatever the tab.
  const tab: Tab = marked && chosen === 'history' ? 'comments' : chosen
  const [older, setOlder] = useState<Activity[]>([])
  const [more, setMore] = useState(ticket.older)
  const [open, setOpen] = useState<Open | null>(() => (drafts.get(draftKey(ticket.key, { kind: 'new' })) ? { kind: 'new' } : null))
  const [edited, setEdited] = useState<Record<string, Adf>>({})
  const [gone, setGone] = useState<string[]>([])
  const [deleting, setDeleting] = useState<Comment>()

  const all = [...ticket.activity, ...older.filter((a) => !ticket.activity.some((b) => b.id === a.id))].filter((a) => !gone.includes(a.id))
  const comments = all.filter((a): a is Comment => a.kind === 'comment').map((c) => (edited[c.id] ? { ...c, body: edited[c.id] } : c))
  const threads = useThreads(comments.map((c) => c.id))
  const { tops, replies } = threadsOf(comments, threads)
  const changes = groupChanges(all.filter((a): a is Change => a.kind === 'change'))
  const entries: { at: string; comment?: Comment; change?: ChangeGroup }[] = [
    ...(tab === 'history' ? [] : tops.map((c) => ({ at: c.at, comment: c }))),
    ...(tab === 'comments' ? [] : changes.map((g) => ({ at: g.at, change: g })))
  ].sort((a, b) => b.at.localeCompare(a.at))

  // Older ones load when the end of the list comes into view.
  const wanted = (tab !== 'history' && more.comments) || (tab !== 'comments' && more.changes)
  const loading = useRef(false)
  const loadOlder = async () => {
    if (loading.current) return
    loading.current = true
    try {
      if (tab !== 'history' && more.comments) {
        const page = await jira.comments(ticket.key, comments.length)
        setOlder((o) => [...o, ...page.comments])
        setMore((m) => ({ ...m, comments: page.more }))
      } else {
        const history = await jira.history(ticket.key)
        setOlder((o) => [...o, ...history])
        setMore((m) => ({ ...m, changes: false }))
      }
    } catch (error) {
      toast.error(asJiraError(error).message)
    } finally {
      loading.current = false
    }
  }

  const close = () => setOpen(null)
  const save = async (text: string) => {
    if (!open) return
    if (open.kind === 'new') await jira.comment(ticket.key, text)
    else if (open.kind === 'reply') {
      // A reply to a reply starts with that person's name: the reply names them already.
      const words = open.to.who ? text.replace(new RegExp(`^@${escape(open.to.who.name)}\\b[,:]?\\s*`), '') : text
      const id = await jira.reply(ticket.key, replyBody(open.to, shownBody(open.to, threads, comments), words), open.thread)
      parents.set(id, open.thread)
    } else {
      const body: Doc = { type: 'doc', version: 1, content: [...splitReply(open.comment.body).prefix, ...(textToAdf(text).content ?? [])] }
      await jira.editComment(ticket.key, open.comment.id, body)
      setEdited((e) => ({ ...e, [open.comment.id]: body }))
    }
    if (open.kind === 'new' && tab === 'history') setChosen('comments')
    close()
    reload()
  }

  const remove = async (comment: Comment) => {
    setGone((g) => [...g, comment.id])
    try {
      await jira.deleteComment(ticket.key, comment.id)
      reload()
    } catch (error) {
      setGone((g) => g.filter((id) => id !== comment.id))
      toast.error(asJiraError(error).message)
    }
  }

  const actions: CommentActions = {
    reply: (to, thread) => setOpen({ kind: 'reply', to, thread }),
    edit: (comment) => setOpen({ kind: 'edit', comment }),
    remove: setDeleting,
    mine: (comment) => !!me && comment.who?.id === me.id
  }
  const box = (o: Open, placeholder: string, initial = '') => (
    <Box key={draftKey(ticket.key, o)} draft={draftKey(ticket.key, o)} initial={initial} placeholder={placeholder} onCancel={close} onSave={save} />
  )
  const row = (c: Comment, top: Comment) => (
    <CommentRow
      key={c.id}
      ticket={ticket}
      comment={c}
      body={shownBody(c, threads, comments, top)}
      marked={c.id === marked}
      actions={actions}
      thread={top.id}
      editing={open?.kind === 'edit' && open.comment.id === c.id ? box(open, 'Comment', plainText(splitReply(c.body).rest)) : undefined}
    />
  )

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">Activity</h3>
        <Tabs value={tab} onValueChange={(v) => setChosen(v as Tab)} className="ml-auto">
          <TabsList>
            <TabsTrigger size="sm" value="all">
              All
            </TabsTrigger>
            <TabsTrigger size="sm" value="comments">
              Comments
            </TabsTrigger>
            <TabsTrigger size="sm" value="history">
              History
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {tab !== 'history' &&
        (open?.kind === 'new' ? (
          box(open, 'Add a comment')
        ) : (
          <button
            type="button"
            className="flex h-9 w-full items-center rounded-lg border border-input px-3 text-left text-sm text-muted-foreground hover:bg-muted/40"
            onClick={() => setOpen({ kind: 'new' })}
          >
            Add a comment
          </button>
        ))}
      <div className="flex flex-col gap-4">
        {entries.map((e) => {
          const c = e.comment
          if (!c) return e.change && <ChangeLine key={e.change.id} group={e.change} />
          const under = replies.get(c.id) ?? []
          const replying = open?.kind === 'reply' && open.thread === c.id ? open : null
          return (
            <div key={c.id} className="flex flex-col gap-3">
              {row(c, c)}
              {(under.length > 0 || replying) && (
                <div className="ml-8.5 flex flex-col gap-3 border-l-2 pl-3">
                  {under.map((r) => row(r, c))}
                  {replying && box(replying, `Reply to ${replying.to.who?.name ?? 'this comment'}`, replying.to !== c && replying.to.who ? `@${replying.to.who.name} ` : '')}
                </div>
              )}
            </div>
          )
        })}
        {!entries.length && !wanted && <span className="text-sm text-muted-foreground">{tab === 'history' ? 'No change yet' : 'No comment yet'}</span>}
        {wanted && <End onSeen={() => void loadOlder()} />}
      </div>
      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(undefined)}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && void remove(deleting)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

/** The end of the list: older ones load when it shows. */
function End({ onSeen }: { onSeen: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useRef(onSeen)
  useEffect(() => {
    seen.current = onSeen
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = new IntersectionObserver((all) => all.some((e) => e.isIntersecting) && seen.current())
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return (
    <div ref={ref} className="flex justify-center py-2">
      <Spinner className="text-muted-foreground" />
    </div>
  )
}

// ---- threads ----

/** Which thread each comment belongs to, read once per comment. */
function useThreads(ids: string[]): Map<string, string> {
  const [, setRead] = useState(0)
  const unknown = ids.filter((id) => !parents.has(id)).join()
  useEffect(() => {
    if (!unknown) return
    const asked = unknown.split(',')
    // Not known: drawn as comments of their own, and asked again on the next visit.
    jira.threads(asked).then(
      (found) => {
        for (const id of asked) parents.set(id, found[id] ?? '')
        setRead((n) => n + 1)
      },
      () => undefined
    )
  }, [unknown])
  return parents
}

/** The comments that start a thread, and the replies under each one, oldest first. */
function threadsOf(comments: Comment[], threads: Map<string, string>) {
  const byId = new Map(comments.map((c) => [c.id, c]))
  const topOf = (c: Comment): Comment => {
    const parent = byId.get(threads.get(c.id) ?? '')
    // A reply to a reply goes in the same thread; a deleted or unloaded parent leaves it on its own.
    return parent && parent !== c ? topOf(parent) : c
  }
  const tops: Comment[] = []
  const replies = new Map<string, Comment[]>()
  for (const c of [...comments].sort((a, b) => a.at.localeCompare(b.at))) {
    const top = topOf(c)
    if (top === c) tops.push(c)
    else replies.set(top.id, [...(replies.get(top.id) ?? []), c])
  }
  return { tops, replies }
}

const mention = (person: Person): Adf => ({ type: 'mention', attrs: { id: person.id, text: `@${person.name}` } })

/** A reply as Jira shows it: the person answered named, the first line of what it answers quoted, then the words. */
function replyBody(to: Comment, answered: Adf, text: string): Doc {
  const first = shorten(adfLines(answered)[0] ?? '', 160)
  return {
    type: 'doc',
    version: 1,
    content: [
      ...(to.who ? [{ type: 'paragraph', content: [mention(to.who), { type: 'text', text: ' ' }] }] : []),
      ...(first ? [{ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: first }] }] }] : []),
      ...(textToAdf(text).content ?? [])
    ]
  }
}

/** A reply made here: the name and the quote it starts with, and the rest. */
function splitReply(body: Adf): { prefix: Adf[]; rest: Adf[]; named?: Adf } {
  const nodes = body.content ?? []
  const first = (nodes[0]?.type === 'paragraph' && nodes[0].content?.filter((c) => c.type !== 'text' || c.text?.trim())) || []
  const named = first.length === 1 && first[0].type === 'mention' ? first[0] : undefined
  const n = (named ? 1 : 0) + (nodes[named ? 1 : 0]?.type === 'blockquote' ? 1 : 0)
  return { prefix: nodes.slice(0, n), rest: nodes.slice(n), named }
}

/**
 * What a comment shows. In a thread a reply loses the quote and the name of the one who started it, which the thread
 * says already; a reply to another reply keeps that person's name at its start.
 */
function shownBody(c: Comment, threads: Map<string, string>, comments: Comment[], top?: Comment): Adf {
  if (!threads.get(c.id)) return c.body
  const start = top ?? comments.find((x) => x.id === threads.get(c.id))
  if (!start || start === c) return c.body
  const { rest, named } = splitReply(c.body)
  if (!named || named.attrs?.id === start.who?.id) return { ...c.body, content: rest }
  const [first, ...others] = rest
  const lead = first?.type === 'paragraph' ? { ...first, content: [named, { type: 'text', text: ' ' }, ...(first.content ?? [])] } : { type: 'paragraph', content: [named] }
  return { ...c.body, content: first?.type === 'paragraph' ? [lead, ...others] : [lead, ...rest] }
}

/** A comment as the text it was typed as, when nothing of it would be lost by editing it in a plain box. */
function plainText(nodes: Adf[]): string | undefined {
  const words = (c: Adf) => (c.type === 'hardBreak' ? '\n' : c.type === 'text' && (c.marks ?? []).every((m) => m.type === 'link' && m.attrs?.href === c.text) ? (c.text ?? '') : undefined)
  const lines = nodes.map((p) => (p.type === 'paragraph' ? (p.content ?? []).map(words) : [undefined]))
  return lines.every((l) => l.every((w) => w !== undefined)) ? lines.map((l) => l.join('')).join('\n\n') : undefined
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ---- a comment ----

interface CommentActions {
  reply: (to: Comment, thread: string) => void
  edit: (comment: Comment) => void
  remove: (comment: Comment) => void
  mine: (comment: Comment) => boolean
}

/** "Today, 09:12", else as everywhere in the app. */
const said = (at: string) => (isToday(new Date(at)) ? `Today, ${format(new Date(at), 'HH:mm')}` : when(at))

function CommentRow({
  ticket,
  comment,
  body,
  marked,
  actions,
  thread,
  editing
}: {
  ticket: TicketDetail
  comment: Comment
  body: Adf
  marked: boolean
  actions: CommentActions
  thread: string
  editing?: ReactNode
}) {
  const [menu, setMenu] = useState(false)
  // Reply and Edit open a box that takes the focus: the closing menu must not take it back.
  const boxNext = useRef(false)
  const opening: CommentActions = {
    ...actions,
    reply: (...args) => {
      boxNext.current = true
      actions.reply(...args)
    },
    edit: (c) => {
      boxNext.current = true
      actions.edit(c)
    }
  }
  const keepFocus = (e: Event) => {
    if (boxNext.current) e.preventDefault()
    boxNext.current = false
  }
  const items = (kind: 'context' | 'dropdown') => <CommentMenuItems kind={kind} ticket={ticket} comment={comment} body={body} actions={opening} thread={thread} />
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={marked ? (el) => el?.scrollIntoView({ block: 'center' }) : undefined}
          className={cn('group/comment flex gap-2.5', marked && 'rounded-md ring-2 ring-ring ring-offset-4 ring-offset-background')}
        >
          <PersonMark person={comment.who} className="mt-px size-6" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {/* Its first line is the handle that drags it onto a chat, so its words can still be selected. */}
            <div className="flex h-5 cursor-grab items-center gap-2 text-sm" {...draggable(commentItem(ticket, comment))}>
              <span className="truncate font-medium">{comment.who?.name ?? 'Someone'}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{said(comment.at)}</span>
              <DropdownMenu open={menu} onOpenChange={setMenu}>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="More"
                    className={cn('ml-auto opacity-0 group-hover/comment:opacity-100 focus-visible:opacity-100', menu && 'opacity-100')}
                  >
                    <MoreHorizontalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52" onCloseAutoFocus={keepFocus}>
                  {items('dropdown')}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {editing ?? (
              <>
                <AdfView doc={body} url={ticket.url} attachments={ticket.attachments} className="text-sm" />
                <button type="button" className="self-start py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => actions.reply(comment, thread)}>
                  Reply
                </button>
              </>
            )}
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52" onCloseAutoFocus={keepFocus}>{items('context')}</ContextMenuContent>
    </ContextMenu>
  )
}

/** The same menu items in the right-click menu and in the ⋯. */
const KINDS: Record<'context' | 'dropdown', { Item: ComponentType<any>; Separator: ComponentType<any> }> = {
  context: { Item: ContextMenuItem, Separator: ContextMenuSeparator },
  dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator }
}

function CommentMenuItems({ kind, ticket, comment, body, actions, thread }: { kind: 'context' | 'dropdown'; ticket: TicketDetail; comment: Comment; body: Adf; actions: CommentActions; thread: string }) {
  const { Item, Separator } = KINDS[kind]
  const chat = useChatOnScreen()
  const link = `${ticket.url}?focusedCommentId=${encodeURIComponent(comment.id)}`
  const copy = (text: string, done: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast(done),
      () => toast.error('Could not copy')
    )
  const editable = plainText(splitReply(comment.body).rest) !== undefined
  return (
    <>
      <Item onSelect={() => actions.reply(comment, thread)}>
        <MessageSquareIcon />
        Reply
      </Item>
      {chat && (
        <Item onSelect={() => attachToChat(commentItem(ticket, comment))}>
          <PaperclipIcon />
          Attach to chat
        </Item>
      )}
      <Separator />
      <Item onSelect={() => void copy(adfToMarkdown(body), 'Text copied')}>
        <CopyIcon />
        Copy text
      </Item>
      <Item onSelect={() => void copy(link, 'Link copied')}>
        <LinkIcon />
        Copy link
      </Item>
      <Item onSelect={() => openUrl(link)}>
        <ExternalLinkIcon />
        Open in Jira
      </Item>
      {actions.mine(comment) && (
        <>
          <Separator />
          {editable && (
            <Item onSelect={() => actions.edit(comment)}>
              <PencilIcon />
              Edit
            </Item>
          )}
          <Item variant="destructive" onSelect={() => actions.remove(comment)}>
            <Trash2Icon />
            Delete
          </Item>
        </>
      )}
    </>
  )
}

/** A comment, a reply or an edit being written. ⌘↵ saves; the draft stays until it is sent. */
function Box({ draft, initial, placeholder, onCancel, onSave }: { draft: string; initial: string; placeholder: string; onCancel: () => void; onSave: (text: string) => Promise<void> }) {
  const [text, setText] = useState(drafts.get(draft) ?? initial)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<JiraError>()
  const write = (value: string) => {
    drafts.set(draft, value)
    setText(value)
  }
  const send = async () => {
    if (!text.trim() || sending) return
    setSending(true)
    setError(undefined)
    try {
      await onSave(text.trim())
      drafts.delete(draft)
    } catch (e) {
      setError(asJiraError(e))
      setSending(false)
    }
  }
  const cancel = () => {
    drafts.delete(draft)
    onCancel()
  }
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        autoFocus
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-h-16 text-sm"
        value={text}
        readOnly={sending}
        onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
          else if (e.key === 'Escape' && !text.trim()) cancel()
        }}
      />
      {error && (
        <div role="alert" className="flex flex-col gap-0.5 text-sm text-destructive">
          {error.message}
          <Said lines={error.said} />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={cancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={sending || !text.trim()} onClick={() => void send()}>
          {sending && <Spinner data-icon="inline-start" />}
          Save
        </Button>
      </div>
    </div>
  )
}

// ---- history ----

interface ChangeGroup {
  id: string
  at: string
  who: Person | null
  changes: Change[]
}

/** One person's changes in the same minute are one line. */
function groupChanges(changes: Change[]): ChangeGroup[] {
  const groups: ChangeGroup[] = []
  for (const c of [...changes].sort((a, b) => a.at.localeCompare(b.at))) {
    const last = groups.at(-1)
    if (last && last.who?.id === c.who?.id && last.at.slice(0, 16) === c.at.slice(0, 16)) last.changes.push(c)
    else groups.push({ id: c.id, at: c.at, who: c.who, changes: [c] })
  }
  return groups
}

/** "Tomas Lind moved this from Code Review to Ready for QA and assigned this to Ines Marchetti · Dec 3, 16:40". */
function ChangeLine({ group }: { group: ChangeGroup }) {
  const words = group.changes.map(whatChanged)
  const all = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]
  return (
    <div className="flex items-baseline gap-2.5 text-xs text-muted-foreground">
      <span className="flex w-6 shrink-0 justify-center self-center">
        <span className="size-1 rounded-full bg-muted-foreground/60" />
      </span>
      <span className="min-w-0 wrap-break-word">
        {group.who?.name ?? 'Jira'} {all} · {said(group.at)}
      </span>
    </div>
  )
}

/** Jira's names for its own fields, as a sentence says them. */
const NAMES: Record<string, string> = {
  summary: 'the title',
  description: 'the description',
  environment: 'the environment',
  duedate: 'Due date',
  issuetype: 'Type',
  IssueParentAssociation: 'Parent'
}
/** "Story Points" → "Story points"; a word in capitals stays so. */
const nameOf = (field: string) => NAMES[field] ?? field.charAt(0).toUpperCase() + field.slice(1).replace(/ (\w)(\w*)/g, (all, first: string, rest: string) => (rest === rest.toLowerCase() ? ` ${first.toLowerCase()}${rest}` : all))

/** A long text or a list says nothing in one line. */
const short = (value: string | undefined) => (value && value.length <= 80 && !value.includes('\n') ? value : undefined)

const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0])
const plural = (word: string, items: string[]) => `the ${word}${items.length > 1 ? 's' : ''} ${list(items)}`

/** What lists of values gained and lost: Jira writes a ticket's sprints with commas, its labels with spaces. */
function gained(field: string, from = '', to = '') {
  const split = (text: string) => text.split(field === 'labels' ? /\s+/ : /\s*,\s*/).filter(Boolean)
  const before = split(from)
  const after = split(to)
  return { added: after.filter((x) => !before.includes(x)), removed: before.filter((x) => !after.includes(x)) }
}

function whatChanged(change: Change): string {
  const field = change.field
  const lower = field.toLowerCase()
  if (lower === 'status' && change.to) return `moved this${change.from ? ` from ${change.from}` : ''} to ${change.to}`
  if (lower === 'assignee') return change.to ? `assigned this to ${change.to}` : `unassigned ${change.from ?? 'this'}`
  if (lower === 'sprint') {
    const { added, removed } = gained(field, change.from, change.to)
    if (added.length && removed.length) return `moved this from ${list(removed)} to ${list(added)}`
    if (added.length) return `added this to ${list(added)}`
    if (removed.length) return `removed this from ${list(removed)}`
  }
  if (lower === 'labels') {
    const { added, removed } = gained(field, change.from, change.to)
    const parts = [added.length && `added ${plural('label', added)}`, removed.length && `removed ${plural('label', removed)}`].filter(Boolean)
    if (parts.length) return parts.join(' and ')
  }
  if (lower === 'attachment') return change.to ? `attached ${change.to}` : `removed the attachment ${change.from ?? ''}`.trim()
  const name = nameOf(field)
  const from = short(change.from)
  const to = short(change.to)
  if ((change.to && !to) || (change.from && !from && !change.to)) return `edited ${name}`
  if (!change.to) return `cleared ${name}`
  return from ? `changed ${name} from ${from} to ${to}` : `set ${name} to ${to}`
}
