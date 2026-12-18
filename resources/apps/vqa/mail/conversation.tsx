import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  AppToolbar,
  AppToolbarSpacer,
  Button,
  ButtonGroup,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Separator,
  Skeleton
} from '@renshi/ui'
import { askAgent, attachToChat, setTitle, useCommands, useData, useQuery, useSessions } from '@renshi/app'
import {
  ArchiveIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  FolderInputIcon,
  ForwardIcon,
  InboxIcon,
  ListChecksIcon,
  MailIcon,
  MailOpenIcon,
  MoreHorizontalIcon,
  PlusIcon,
  ReplyAllIcon,
  ReplyIcon,
  SparklesIcon,
  StarIcon,
  TagIcon,
  Trash2Icon
} from 'lucide-react'
import { mail } from './calls'
import { InlineReply, useCompose } from './compose/compose'
import { SendingLine } from './compose/held'
import { messagesText, replyAllUseful } from './format'
import { conversationItem } from './items'
import { Fold, MessageLine, OpenMessage } from './message'
import { ASK_KEYS, ForGoodDialog, MailboxMark, MoveMenu, ProblemAlert, SessionChip, SessionDot, Tip, useCanLabel } from './parts'
import { SelectionPane } from './selection-bar'
import { useMail } from './shell'
import { mailboxLabel, type Action, type Conversation, type DraftKind, type MessageView } from './types'

/**
 * The open conversation (`/:box/:thread`): the toolbar of what acts on the whole of it, its head (subject, how many and
 * where, its sessions), the earlier messages a line each (long runs folded), the newest and the unread ones open, and
 * the reply under the last. Opening it reads it. Archive, Delete and Move open the next one; Undo is in the toast. Ask
 * agent (the toolbar, Renshi's ⌘J) hands it to a chat. With several mailboxes its head names its mailbox.
 * Embedded in Renshi's Notifications it shows without its toolbar.
 */
export function ConversationPage() {
  const m = useMail()
  if (m.count && m.width !== 'narrow' && !m.embedded) return <SelectionPane />
  return <OpenConversation key={m.thread} thread={m.thread!} />
}

/** No conversation open: "Nothing open", or what to do with the selection. */
export function NothingOpen() {
  const m = useMail()
  useEffect(() => {
    if (m.embedded && m.placeName) setTitle(m.placeName)
  }, [m.embedded, m.placeName])
  if (m.count) return <SelectionPane />
  return (
    <section aria-label="Conversation" className="flex min-w-0 flex-1 flex-col items-center justify-center">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>Nothing open</EmptyTitle>
        </EmptyHeader>
      </Empty>
    </section>
  )
}

/** Which messages show whole: the newest, and those unread when the conversation was opened. */
function firstOpen(messages: MessageView[]): Set<number> {
  const open = new Set(messages.filter((x) => x.unread).map((x) => x.id))
  const last = messages.at(-1)
  if (last) open.add(last.id)
  return open
}

type Shown = { kind: 'message'; message: MessageView } | { kind: 'fold'; count: number }

/** The messages as shown: a run of five or more closed ones keeps its first and its last two, the rest folded. */
function shownMessages(messages: MessageView[], open: Set<number>, unfolded: boolean): Shown[] {
  const out: Shown[] = []
  let run: MessageView[] = []
  const flush = () => {
    if (!unfolded && run.length >= 5) {
      out.push({ kind: 'message', message: run[0] }, { kind: 'fold', count: run.length - 3 }, ...run.slice(-2).map((message) => ({ kind: 'message' as const, message })))
    } else out.push(...run.map((message) => ({ kind: 'message' as const, message })))
    run = []
  }
  for (const message of messages) {
    if (open.has(message.id)) {
      flush()
      out.push({ kind: 'message', message })
    } else run.push(message)
  }
  flush()
  return out
}

function OpenConversation({ thread }: { thread: string }) {
  const m = useMail()
  const compose = useCompose()
  const placeKey = JSON.stringify(m.place)
  const conv = useData(() => mail.conversation(thread, m.place), [thread, placeKey])
  const account = useQuery(() => mail.account(), [], { key: 'mail-account', fresh: 10 * 60_000 })
  const data = conv.data?.thread === thread ? conv.data : undefined
  // The user's own address: the conversation's mailbox's.
  const me = (m.several ? m.accountOf(data?.account)?.address : undefined) ?? account.data?.address

  // The agent's text of it: asked once the page settled, as it fetches every message's body.
  const [wantText, setWantText] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setWantText(true), 1500)
    return () => clearTimeout(timer)
  }, [])
  const text = useQuery(() => (wantText ? mail.conversationText(thread, m.place) : Promise.resolve(undefined)), [thread, placeKey, wantText], { key: 'mail-text' })

  // Which messages are open, decided once when it loads (reading it must not close the unread ones).
  const [open, setOpen] = useState<Set<number>>()
  const [unfolded, setUnfolded] = useState(false)
  useEffect(() => {
    if (data && !open) setOpen(firstOpen(data.messages))
  }, [data, open])

  // Opening it reads it.
  const read = useRef(false)
  useEffect(() => {
    if (!data || data.gone || read.current) return
    read.current = true
    if (data.messages.some((x) => x.unread)) void m.act([thread], { kind: 'read', read: true }, { quiet: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  useEffect(() => {
    if (data) setTitle(data.gone ? 'Gone' : data.subject.trim() || 'No subject')
  }, [data])

  if (conv.error && !data) {
    return (
      <Pane toolbar={<ConversationToolbar thread={thread} />}>
        <div className="pt-1">
          <ProblemAlert
            title="Could not open this conversation"
            description={conv.error}
            action={
              <Button size="sm" variant="outline" onClick={() => conv.reload()}>
                Try again
              </Button>
            }
          />
        </div>
      </Pane>
    )
  }
  if (!data || !open) {
    return (
      <Pane toolbar={<ConversationToolbar thread={thread} />}>
        <div aria-hidden className="flex flex-col gap-3.5">
          <Skeleton className="h-5 w-8/12" />
          <Skeleton className="h-3 w-3/12" />
          <span className="h-2" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-7/12" />
          <span className="h-2" />
          <Skeleton className="h-30 w-full" />
        </div>
      </Pane>
    )
  }
  if (data.gone) return <Gone />

  return (
    <Loaded
      conversation={data}
      me={me}
      item={conversationItem(data, text.data, m.pathOf(thread), m.several ? m.labelOf(data.account) : undefined)}
      open={open}
      setOpen={setOpen}
      unfolded={unfolded}
      setUnfolded={setUnfolded}
      reply={(kind, id) => compose.reply(kind, id, thread)}
    />
  )
}

type Item = ReturnType<typeof conversationItem>

function Loaded({
  conversation,
  me,
  item,
  open,
  setOpen,
  unfolded,
  setUnfolded,
  reply
}: {
  conversation: Conversation
  me?: string
  item: Item
  open: Set<number>
  setOpen: (open: Set<number>) => void
  unfolded: boolean
  setUnfolded: (on: boolean) => void
  reply: (kind: Exclude<DraftKind, 'new'>, message: number) => void
}) {
  const m = useMail()
  const compose = useCompose()
  const { thread, messages } = conversation
  const last = messages.find((x) => x.id === conversation.last)
  const shown = useMemo(() => shownMessages(messages, open, unfolded), [messages, open, unfolded])
  const lastShown = [...shown].reverse().find((s): s is Extract<Shown, { kind: 'message' }> => s.kind === 'message' && open.has(s.message.id))
  const writing = compose.replyIn(thread)
  // A reply being sent shows in its place, with Undo, until it went.
  const held = writing ? undefined : compose.heldIn(thread)
  const allUseful = !!last && replyAllUseful(last, me)

  // What is on screen for the agent: this conversation (`useScreenContext`, in the shell).
  const { setShown } = m
  useEffect(() => {
    setShown(conversation)
    return () => setShown(undefined)
  }, [conversation, setShown])

  // N and P: the message after or before the one last moved to, opened and in sight.
  const [current, setCurrent] = useState<number>()
  const goTo = (d: 1 | -1) => {
    const at = messages.findIndex((x) => x.id === (current ?? lastShown?.message.id))
    const next = messages[Math.min(messages.length - 1, Math.max(0, at + d))]
    if (!next) return
    setCurrent(next.id)
    setOpen(new Set([...open, next.id]))
    setUnfolded(true)
    setTimeout(() => document.querySelector(`[data-message="${next.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0)
  }

  const replyRow = last && (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Tip label="Reply" keys="R">
        <Button onClick={() => reply('reply', last.id)}>
          <ReplyIcon data-icon="inline-start" />
          Reply
        </Button>
      </Tip>
      {allUseful && (
        <Tip label="Reply all" keys="A">
          <Button variant="outline" onClick={() => reply('replyAll', last.id)}>
            <ReplyAllIcon data-icon="inline-start" />
            Reply all
          </Button>
        </Tip>
      )}
      <Tip label="Forward" keys="F">
        <Button variant="outline" onClick={() => reply('forward', last.id)}>
          <ForwardIcon data-icon="inline-start" />
          Forward
        </Button>
      </Tip>
    </div>
  )

  return (
    <Pane
      toolbar={
        <ConversationToolbar
          thread={thread}
          conversation={conversation}
          item={item}
          extra={[
            ...(last
              ? [
                  { id: 'reply', label: 'Reply', icon: 'reply', keys: 'r', run: () => reply('reply', last.id) },
                  ...(allUseful ? [{ id: 'reply-all', label: 'Reply all', icon: 'reply-all', keys: 'a', run: () => reply('replyAll', last.id) }] : []),
                  { id: 'forward', label: 'Forward', icon: 'forward', keys: 'f', run: () => reply('forward', last.id) }
                ]
              : []),
            { id: 'next-message', label: 'Next message', icon: 'chevron-down', keys: 'n', run: () => goTo(1) },
            { id: 'previous-message', label: 'Previous message', icon: 'chevron-up', keys: 'p', run: () => goTo(-1) }
          ]}
          openAll={() => {
            setOpen(new Set(messages.map((x) => x.id)))
            setUnfolded(true)
          }}
        />
      }
    >
      <Head conversation={conversation} />
      {shown.map((s, i) =>
        s.kind === 'fold' ? (
          <Fold key={`fold-${i}`} count={s.count} onOpen={() => setUnfolded(true)} />
        ) : open.has(s.message.id) ? (
          <OpenMessage
            key={s.message.id}
            message={s.message}
            thread={thread}
            subject={conversation.subject}
            me={me}
            below={
              s !== lastShown ? undefined : writing ? (
                <InlineReply thread={thread} />
              ) : held?.sendAt != null ? (
                <SendingLine className="pt-1" sendAt={held.sendAt} onUndo={() => compose.undoSend(held.id)} />
              ) : (
                replyRow
              )
            }
          />
        ) : (
          <MessageLine key={s.message.id} message={s.message} onOpen={() => setOpen(new Set([...open, s.message.id]))} />
        )
      )}
    </Pane>
  )
}

/** The pane: its toolbar, then the reading column, on the left edge, 672 px at most. */
function Pane({ toolbar, children }: { toolbar: ReactNode; children: ReactNode }) {
  const m = useMail()
  const narrow = m.width === 'narrow'
  return (
    <section aria-label="Conversation" className="relative flex min-w-0 flex-1 flex-col">
      {!m.embedded && toolbar}
      <div className={cn('min-h-0 flex-1 overflow-y-auto', narrow ? 'px-4 pt-4 pb-6' : 'px-6 pt-5 pb-6')}>
        <div className="flex max-w-2xl flex-col">{children}</div>
      </div>
    </section>
  )
}

/** Its subject, how many and where, the sessions it is in (and + to link one). */
function Head({ conversation }: { conversation: Conversation }) {
  const m = useMail()
  const linked = m.sessionsOf(conversation.thread)
  const sessions = useSessions()
  const free = sessions.filter((s) => !linked.some((l) => l.id === s.id))
  const mailbox = m.several ? m.accountOf(conversation.account) : undefined
  return (
    <header className="flex flex-col gap-2 pb-4">
      <h1 className={cn('text-base font-semibold text-pretty break-words', !conversation.subject.trim() && 'text-muted-foreground')}>{conversation.subject.trim() || 'No subject'}</h1>
      <div className="flex min-h-6 flex-wrap items-center gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {mailbox && <MailboxMark account={mailbox} tip />}
          {[mailbox && mailboxLabel(mailbox), messagesText(conversation.messages.length), conversation.where].filter(Boolean).join(' · ')}
        </span>
        {linked.map((s) => (
          <SessionChip key={s.id} session={s} />
        ))}
        {free.length > 0 && (
          <DropdownMenu>
            <Tip label="Link session">
              <DropdownMenuTrigger asChild>
                <Button size="icon-xs" variant="ghost" className="text-muted-foreground" aria-label="Link session">
                  <PlusIcon />
                </Button>
              </DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
              {free.map((s) => (
                <DropdownMenuItem key={s.id} onSelect={() => void mail.linkSession(conversation.thread, s.id)}>
                  <SessionDot session={{ id: s.id, title: s.title, status: s.status, unread: s.unread, project: s.project }} />
                  <span className="truncate">{s.title}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
  )
}

type Extra = { id: string; label: string; icon: string; keys?: string | string[]; run: () => void }

/**
 * What acts on the whole conversation, on the text's left edge; "1 of 19" and previous / next at the end. In Trash: Move
 * to Inbox and Delete for good (which asks); in Spam: Not spam. Narrow: a link back to the list first.
 */
function ConversationToolbar({ thread, conversation, item, extra = [], openAll }: { thread: string; conversation?: Conversation; item?: Item; extra?: Extra[]; openAll?: () => void }) {
  const m = useMail()
  const narrow = m.width === 'narrow'
  const box = 'box' in m.place ? m.place.box : undefined
  const trash = box === 'trash'
  const spam = box === 'spam'
  const rows = m.rows
  const at = rows.findIndex((r) => r.thread === thread)
  const row = rows[at]
  const [moving, setMoving] = useState(false)
  const [labelling, setLabelling] = useState(false)
  const canLabel = useCanLabel()
  const [forGood, setForGood] = useState(false)
  const [star, setStar] = useState<boolean>()
  const starred = star ?? (conversation ? conversation.messages.some((x) => x.starred) : !!row?.starred)
  const unread = conversation ? conversation.messages.some((x) => x.unread) : !!row?.unread

  const step = (d: 1 | -1) => {
    const next = rows[at + d]
    if (next) m.open(next.thread, { replace: true })
  }
  /** Gone from here: the next conversation opens (the one before at the end), else the list. */
  const away = (action: Action) => {
    const next = at >= 0 ? (rows[at + 1] ?? rows[at - 1]) : undefined
    void m.act([thread], action)
    if (next) m.open(next.thread, { replace: true })
    else m.open(undefined, { replace: true })
  }
  const toggleStar = () => {
    setStar(!starred)
    void m.act([thread], { kind: 'star', star: !starred }).then((ok) => !ok && setStar(undefined))
  }
  const markUnread = () => {
    void m.act([thread], { kind: 'read', read: false })
    m.open()
  }
  const markRead = () => void m.act([thread], { kind: 'read', read: true })

  useCommands(
    m.embedded
      ? []
      : [
          {
            title: 'This conversation',
            commands: [
              ...extra.filter((c) => c.id.startsWith('reply') || c.id === 'forward'),
              ...(trash
                ? [
                    { id: 'inbox', label: 'Move to Inbox', icon: 'inbox', run: () => away({ kind: 'inbox' }) },
                    { id: 'delete', label: 'Delete for good', icon: 'trash-2', keys: '#', run: () => setForGood(true) }
                  ]
                : [
                    spam
                      ? { id: 'not-spam', label: 'Not spam', icon: 'inbox', run: () => away({ kind: 'notSpam' }) }
                      : { id: 'archive', label: 'Archive', icon: 'archive', keys: 'e', run: () => away({ kind: 'archive' }) },
                    { id: 'delete', label: 'Delete', icon: 'trash-2', keys: '#', run: () => away({ kind: 'delete' }) }
                  ]),
              ...(item
                ? [
                    { id: 'ask-agent', label: 'Ask agent…', icon: 'sparkles', run: () => void askAgent({ item }) },
                    { id: 'attach', label: 'Attach to chat…', icon: 'paperclip', run: () => attachToChat(item) }
                  ]
                : []),
              { id: 'move', label: 'Move to…', icon: 'folder-input', keys: 'v', run: () => setMoving(true) },
              ...(canLabel ? [{ id: 'label', label: 'Add to folder…', icon: 'tag', keys: 'l', run: () => setLabelling(true) }] : []),
              unread
                ? { id: 'read', label: 'Mark as read', icon: 'mail-open', keys: 'shift+i', run: markRead }
                : { id: 'unread', label: 'Mark as unread', icon: 'mail', keys: 'shift+u', run: markUnread },
              { id: 'star', label: starred ? 'Remove star' : 'Star', icon: 'star', keys: 's', run: toggleStar },
              ...(!spam && !trash ? [{ id: 'spam', label: 'Report spam', icon: 'circle-alert', keys: '!', run: () => away({ kind: 'spam' }) }] : []),
              ...extra.filter((c) => !c.id.startsWith('reply') && c.id !== 'forward'),
              ...(openAll ? [{ id: 'open-all', label: 'Open every message', icon: 'list-checks', run: openAll }] : [])
            ]
          }
        ]
  )

  return (
    <AppToolbar className={cn('gap-1 pr-3', narrow ? 'gap-0.5 pr-2 pl-4' : 'pl-6')}>
      {narrow && (
        <Tip label="Back to the list" keys="U">
          <Link to={m.pathOf()} className="mr-2 text-sm font-medium underline-offset-4 hover:underline">
            {m.placeName || 'Back'}
          </Link>
        </Tip>
      )}
      {trash ? (
        <>
          <Button size="sm" variant="outline" onClick={() => away({ kind: 'inbox' })}>
            <InboxIcon data-icon="inline-start" />
            Move to Inbox
          </Button>
          <Tip label="Delete for good" keys="#">
            <Button size="sm" variant="destructive" onClick={() => setForGood(true)}>
              <Trash2Icon data-icon="inline-start" />
              Delete for good
            </Button>
          </Tip>
        </>
      ) : (
        <>
          {spam ? (
            <Button size="sm" variant="outline" onClick={() => away({ kind: 'notSpam' })}>
              <InboxIcon data-icon="inline-start" />
              Not spam
            </Button>
          ) : (
            <Tip label="Archive" keys="E">
              <Button size="sm" variant="outline" onClick={() => away({ kind: 'archive' })}>
                <ArchiveIcon data-icon="inline-start" />
                Archive
              </Button>
            </Tip>
          )}
          <Tip label="Delete" keys="#">
            <Button size="icon-sm" variant="ghost" aria-label="Delete" onClick={() => away({ kind: 'delete' })}>
              <Trash2Icon />
            </Button>
          </Tip>
        </>
      )}
      <MoveMenu open={moving} onOpenChange={setMoving} onMove={away}>
        <Button size="icon-sm" variant="ghost" aria-label="Move to">
          <FolderInputIcon />
        </Button>
      </MoveMenu>
      {canLabel && (
        <MoveMenu label open={labelling} onOpenChange={setLabelling} onMove={(action) => void m.act([thread], action)}>
          <Button size="icon-sm" variant="ghost" aria-label="Add to folder">
            <TagIcon />
          </Button>
        </MoveMenu>
      )}
      {unread ? (
        <Tip label="Mark as read" keys="⇧ I">
          <Button size="icon-sm" variant="ghost" aria-label="Mark as read" onClick={markRead}>
            <MailOpenIcon />
          </Button>
        </Tip>
      ) : (
        <Tip label="Mark as unread" keys="⇧ U">
          <Button size="icon-sm" variant="ghost" aria-label="Mark as unread" onClick={markUnread}>
            <MailIcon />
          </Button>
        </Tip>
      )}
      <Tip label={starred ? 'Remove star' : 'Star'} keys="S">
        <Button size="icon-sm" variant="ghost" aria-label={starred ? 'Remove star' : 'Star'} aria-pressed={starred} onClick={toggleStar}>
          <StarIcon className={cn(starred && 'fill-warning text-warning')} />
        </Button>
      </Tip>
      <Separator orientation="vertical" className={cn('h-4 self-center', narrow ? 'mx-0.5' : 'mx-1')} />
      {item && (
        <Tip label="Ask agent" keys={ASK_KEYS}>
          <Button size={narrow ? 'icon-sm' : 'sm'} variant="ghost" aria-label="Ask agent" onClick={() => void askAgent({ item })}>
            <SparklesIcon data-icon={narrow ? undefined : 'inline-start'} />
            {!narrow && 'Ask agent'}
          </Button>
        </Tip>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="More">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-58">
          <DropdownMenuItem disabled={!openAll} onSelect={openAll}>
            <ListChecksIcon />
            Open every message
          </DropdownMenuItem>
          {!spam && !trash && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => away({ kind: 'spam' })}>
                <CircleAlertIcon />
                Report spam
                <DropdownMenuShortcut>!</DropdownMenuShortcut>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <AppToolbarSpacer />
      {!narrow && at >= 0 && (
        <span className="pr-1.5 text-xs text-muted-foreground tabular-nums">
          {at + 1} of {rows.length}
        </span>
      )}
      <ButtonGroup>
        <Tip label="Previous" keys="K">
          <Button size="icon-sm" variant="outline" aria-label="Previous" disabled={at <= 0} onClick={() => step(-1)}>
            <ChevronUpIcon />
          </Button>
        </Tip>
        <Tip label="Next" keys="J">
          <Button size="icon-sm" variant="outline" aria-label="Next" disabled={at < 0 || at >= rows.length - 1} onClick={() => step(1)}>
            <ChevronDownIcon />
          </Button>
        </Tip>
      </ButtonGroup>
      <ForGoodDialog
        open={forGood}
        onOpenChange={setForGood}
        what={`“${conversation?.subject.trim() || row?.subject.trim() || 'No subject'}”`}
        onConfirm={() => away({ kind: 'deleteForGood' })}
      />
    </AppToolbar>
  )
}

/** Moved or deleted elsewhere (`Gone`). */
function Gone() {
  const m = useMail()
  const next = m.rows[0]
  return (
    <section aria-label="Conversation" className="flex min-w-0 flex-1 flex-col">
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MailIcon />
          </EmptyMedia>
          <EmptyTitle>This conversation is no longer in {m.placeName}</EmptyTitle>
          <EmptyDescription>It was moved or deleted elsewhere.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={() => (next ? m.open(next.thread, { replace: true }) : m.open(undefined, { replace: true }))}>
            {next ? 'Open the next one' : `Back to ${m.placeName}`}
          </Button>
        </EmptyContent>
      </Empty>
    </section>
  )
}
