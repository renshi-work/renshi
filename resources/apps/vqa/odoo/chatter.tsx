import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import {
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
  toast,
  ToggleGroup,
  ToggleGroupItem
} from '@renshi/ui'
import { attachToChat, draggable, openUrl, useChatOnScreen } from '@renshi/app'
import { format, isToday } from 'date-fns'
import { CopyIcon, ExternalLinkIcon, LinkIcon, LockIcon, MailIcon, MoreHorizontalIcon, PaperclipIcon } from 'lucide-react'
import { plainText } from './activity'
import { odoo } from './data'
import { commentItem } from './items'
import { asOdooError, PersonMark, Said, when } from './parts'
import { Prose, siteOf } from './prose'
import { ACTIVITY_PAGE } from './tasks'
import type { ActivityItem, OdooError, Partner, TaskDetail } from './types'

/**
 * A task's Activity, Odoo's chatter: All, Comments or History, newest first, the box on top. It opens on Comments.
 * The box opens on Note (the team only); Message emails every follower, and says so: it changes colour, names them,
 * and its button says how many it goes to. Odoo's chatter is flat: no Reply, and no Edit or Delete in the first version.
 */

type Comment = Extract<ActivityItem, { kind: 'comment' }>
type Tab = 'all' | 'comments' | 'history'
type Mode = 'note' | 'message'

/** What is being written, by task and mode: going to another task and back keeps it. */
const drafts = new Map<string, string>()

/** Where the page was opened: a comment, a line of History (`?history=`), or History itself. */
export type Marked = { comment?: number; history?: number; historyTab?: boolean }

export function ActivitySection({ task, marked, reload }: { task: TaskDetail; marked: Marked; reload: () => void }) {
  const [chosen, setChosen] = useState<Tab>(() => (marked.history !== undefined || marked.historyTab ? 'history' : 'comments'))
  const [older, setOlder] = useState<ActivityItem[]>([])
  const [offset, setOffset] = useState(ACTIVITY_PAGE)
  const [more, setMore] = useState(task.olderActivity)

  // A notification opened on another line of the same task.
  const opened = JSON.stringify(marked)
  const [was, setWas] = useState(opened)
  if (was !== opened) {
    setWas(opened)
    if (marked.comment !== undefined) setChosen('comments')
    else if (marked.history !== undefined || marked.historyTab) setChosen('history')
  }
  const tab = chosen

  const all = [...task.activity, ...older.filter((a) => !task.activity.some((b) => b.id === a.id))].sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id)
  const shown = all.filter((a) => (tab === 'all' ? true : tab === 'comments' ? a.kind === 'comment' : a.kind !== 'comment'))
  const outlined = marked.comment ?? nearestHistory(all, marked.history)

  const loading = useRef(false)
  const loadOlder = async () => {
    if (loading.current) return
    loading.current = true
    try {
      const page = await odoo.activity(task.id, offset)
      setOlder((o) => [...o, ...page.items])
      setOffset((n) => n + ACTIVITY_PAGE)
      setMore(page.more)
    } catch (error) {
      toast.error(asOdooError(error).message)
      setMore(false)
    } finally {
      loading.current = false
    }
  }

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
      {tab !== 'history' && (
        <Composer
          key={task.id}
          task={task}
          onSent={() => {
            reload()
          }}
        />
      )}
      <div className="flex flex-col gap-4">
        {shown.map((a) =>
          a.kind === 'comment' ? (
            <CommentRow key={a.id} task={task} comment={a} marked={a.id === outlined} />
          ) : (
            <HistoryLine key={a.id} item={a} marked={a.id === outlined} site={siteOf(task.url)} />
          )
        )}
        {!shown.length && !more && <span className="text-sm text-muted-foreground">{tab === 'history' ? 'No change yet' : tab === 'comments' ? 'No comment yet' : 'Nothing yet'}</span>}
        {more && <End onSeen={() => void loadOlder()} />}
      </div>
    </section>
  )
}

/**
 * The History line a notification names. "Assigned to you" names Odoo's notice to the user, which Activity does not
 * show: the change written with it (the nearest line, a change of assignees first) stands for it.
 */
function nearestHistory(all: ActivityItem[], id: number | undefined): number | undefined {
  if (id === undefined) return undefined
  const lines = all.filter((a) => a.kind !== 'comment')
  if (lines.some((a) => a.id === id)) return id
  const assignees = lines.filter((a) => a.kind === 'history' && a.changes.some((c) => c.field === 'user_ids'))
  const pool = assignees.length ? assignees : lines
  return pool.reduce<ActivityItem | undefined>((best, a) => (!best || Math.abs(a.id - id) < Math.abs(best.id - id) ? a : best), undefined)?.id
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

/** "Today, 09:12", else as everywhere in the app. */
const said = (at: string) => (isToday(new Date(at)) ? `Today, ${format(new Date(at), 'HH:mm')}` : when(at))

/** Scrolls an outlined line into the middle of the page, once. */
export const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' })

// ---- the box ----

/** The followers a message reaches: everyone following but the writer. */
const recipients = (task: TaskDetail, me?: number) => task.followers.filter((f) => f.id !== me)

const firstName = (p: Partner) => p.name.split(/\s+/)[0]

function Composer({ task, onSent }: { task: TaskDetail; onSent: () => void }) {
  const [mode, setMode] = useState<Mode>('note')
  const draftKey = `${task.id}`
  const [text, setText] = useState(drafts.get(draftKey) ?? '')
  // The people picked with @, by the name written.
  const [named, setNamed] = useState<Map<string, Partner>>(new Map())
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<OdooError>()
  const box = useRef<HTMLTextAreaElement>(null)
  // A note named to someone outside the company would email them: a note names the team only.
  const mention = useMention(task.id, box, text, mode === 'note')
  const me = useMePartner()
  const to = recipients(task, me)

  const write = (value: string) => {
    drafts.set(draftKey, value)
    setText(value)
  }
  const send = async () => {
    const words = text.trim()
    if (!words || sending || (mode === 'message' && !to.length)) return
    setSending(true)
    setError(undefined)
    try {
      const mentions = [...named].filter(([name, p]) => words.includes(`@${name}`) && (mode === 'message' || !p.external)).map(([, p]) => p.id)
      await odoo.comment(task.id, { text: words, as: mode, mentions })
      drafts.delete(draftKey)
      setText('')
      setNamed(new Map())
      setMode('note')
      onSent()
    } catch (e) {
      setError(asOdooError(e))
    } finally {
      setSending(false)
    }
  }
  const pick = (p: Partner) => {
    const next = mention.insert(p.name)
    if (next === undefined) return
    write(next.text)
    setNamed((m) => new Map(m).set(p.name, p))
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange(next.caret, next.caret)
    })
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention.onKeyDown(e, pick)) return
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void send()
    }
  }
  const message = mode === 'message'

  return (
    <div className={cn('relative flex flex-col gap-2 rounded-lg border p-2.5 transition-colors', message ? 'border-info/60 bg-info/5' : 'bg-warning/5')}>
      <Textarea
        ref={box}
        placeholder={message ? 'Write to the followers' : 'Write a note for the team'}
        aria-label={message ? 'Message to the followers' : 'Note for the team'}
        className="min-h-16 border-0 bg-transparent p-1 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
        value={text}
        readOnly={sending}
        onChange={(e) => write(e.target.value)}
        onKeyDown={onKeyDown}
        onSelect={mention.onCaret}
        onBlur={() => setTimeout(mention.close, 150)}
      />
      {mention.open && (
        <MentionList
          people={mention.people}
          active={mention.active}
          onPick={pick}
          onHover={mention.setActive}
        />
      )}
      {error && (
        <div role="alert" className="flex flex-col gap-0.5 px-1 text-sm text-destructive">
          {error.message}
          <Said lines={error.said} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" size="sm" variant="outline" value={mode} onValueChange={(v) => v && setMode(v as Mode)}>
          <ToggleGroupItem value="note">Note</ToggleGroupItem>
          <ToggleGroupItem value="message">Message</ToggleGroupItem>
        </ToggleGroup>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
          {message ? <MailIcon className="size-3.5 shrink-0" /> : <LockIcon className="size-3.5 shrink-0" />}
          <span className="min-w-0 wrap-break-word">
            {message ? (to.length ? `Emails ${to.map((p) => (p.external && p.company ? `${firstName(p)} (${p.company})` : firstName(p))).join(', ')}` : 'No follower to send to') : 'Team only'}
          </span>
        </span>
        <Button size="sm" className="ml-auto" disabled={sending || !text.trim() || (message && !to.length)} onClick={() => void send()}>
          {sending && <Spinner data-icon="inline-start" />}
          {message ? `Send to ${to.length} ${to.length === 1 ? 'follower' : 'followers'}` : 'Log note'}
        </Button>
      </div>
    </div>
  )
}

/** The user's own contact, to leave them out of a message's recipients (asked once for the installation). */
let mePartner: number | undefined
function useMePartner(): number | undefined {
  const [id, setId] = useState(mePartner)
  useEffect(() => {
    if (mePartner !== undefined) return
    void odoo.me().then(
      (me) => {
        mePartner = me.partnerId
        setId(me.partnerId)
      },
      () => undefined
    )
  }, [])
  return id
}

// ---- @ ----

/** The word after an @ the caret is in, if any: `@ma` → { at, word: 'ma' }. */
function atWord(text: string, caret: number): { at: number; word: string } | undefined {
  const before = text.slice(0, caret)
  const m = /(^|\s)@([^\s@]{0,30})$/.exec(before)
  return m ? { at: before.length - m[2].length - 1, word: m[2] } : undefined
}

function useMention(taskId: number, box: RefObject<HTMLTextAreaElement | null>, text: string, teamOnly: boolean) {
  const [query, setQuery] = useState<{ at: number; word: string }>()
  const [people, setPeople] = useState<Partner[]>([])
  const [active, setActive] = useState(0)

  const onCaret = () => {
    const el = box.current
    setQuery(el ? atWord(el.value, el.selectionStart) : undefined)
  }
  // The caret moves with typing too.
  useEffect(onCaret, [text]) // eslint-disable-line react-hooks/exhaustive-deps

  const word = query?.word
  useEffect(() => {
    if (word === undefined) return
    let live = true
    const timer = setTimeout(() => {
      odoo.mentionable(taskId, word).then(
        (found) => {
          if (!live) return
          setPeople(found.filter((p) => !teamOnly || !p.external).slice(0, 8))
          setActive(0)
        },
        () => live && setPeople([])
      )
    }, 150)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [taskId, word, teamOnly])

  const open = !!query && people.length > 0
  return {
    open,
    people,
    active,
    setActive,
    onCaret,
    close: () => setQuery(undefined),
    /** The text with the @word replaced by the name, and where the caret goes. */
    insert: (name: string) => {
      const el = box.current
      if (!el || !query) return undefined
      const end = el.selectionStart
      const next = `${el.value.slice(0, query.at)}@${name} ${el.value.slice(end)}`
      setQuery(undefined)
      return { text: next, caret: query.at + name.length + 2 }
    },
    /** Arrows, Enter and Tab pick, Escape closes; true when the key was the list's. */
    onKeyDown: (e: KeyboardEvent, pick: (p: Partner) => void) => {
      if (!open) return false
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : people.length - 1)) % people.length)
      else if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey) || e.key === 'Tab') pick(people[active])
      else if (e.key === 'Escape') setQuery(undefined)
      else return false
      e.preventDefault()
      return true
    }
  }
}

function MentionList({ people, active, onPick, onHover }: { people: Partner[]; active: number; onPick: (p: Partner) => void; onHover: (i: number) => void }) {
  return (
    <div role="listbox" aria-label="People" className="absolute inset-x-2.5 top-full z-20 mt-1 flex max-h-64 flex-col overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
      {people.map((p, i) => (
        <button
          key={p.id}
          type="button"
          role="option"
          aria-selected={i === active}
          className={cn('flex items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm', i === active && 'bg-accent text-accent-foreground')}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => onHover(i)}
          onClick={() => onPick(p)}
        >
          <PersonMark person={p} />
          <span className="truncate">{p.name}</span>
          {p.external && p.company && <span className="ml-auto shrink-0 truncate pl-2 text-xs text-muted-foreground">{p.company}</span>}
        </button>
      ))}
    </div>
  )
}

// ---- a comment ----

const KINDS: Record<'context' | 'dropdown', { Item: ComponentType<any>; Separator: ComponentType<any> }> = {
  context: { Item: ContextMenuItem, Separator: ContextMenuSeparator },
  dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator }
}

/** What a comment was: a note, a message to the followers, an email received. */
function Kind({ task, comment }: { task: TaskDetail; comment: Comment }) {
  if (comment.as === 'note')
    return (
      <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        <LockIcon className="size-3" />
        Note
      </span>
    )
  // Odoo does not keep whom a message reached: the followers now, but its writer.
  const n = task.followers.filter((f) => f.id !== comment.who?.id).length
  return (
    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
      <MailIcon className="size-3" />
      {comment.as === 'email' ? 'By email' : `To ${n} ${n === 1 ? 'follower' : 'followers'}`}
    </span>
  )
}

function CommentRow({ task, comment, marked }: { task: TaskDetail; comment: Comment; marked: boolean }) {
  const [menu, setMenu] = useState(false)
  const site = siteOf(task.url)
  const items = (kind: 'context' | 'dropdown') => <CommentMenuItems kind={kind} task={task} comment={comment} />
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={marked ? intoView : undefined}
          className={cn(
            'group/comment flex gap-2.5 rounded-md',
            comment.as === 'note' && '-mx-2 bg-warning/10 px-2 py-1.5',
            marked && 'ring-2 ring-ring ring-offset-4 ring-offset-background'
          )}
        >
          <PersonMark person={comment.who} className="mt-px size-6" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {/* Its first line is the handle that drags it onto a chat, so its words can still be selected. */}
            <div className="flex min-h-5 cursor-grab flex-wrap items-center gap-x-2 text-sm" {...draggable(commentItem(task, comment))}>
              <span className="truncate font-medium">{comment.who?.name ?? 'Someone'}</span>
              {comment.who?.external && comment.who.company && <span className="truncate text-xs text-muted-foreground">{comment.who.company}</span>}
              <Kind task={task} comment={comment} />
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
                <DropdownMenuContent align="end" className="w-52">
                  {items('dropdown')}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <Prose html={comment.body} site={site} />
            {comment.attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {comment.attachments.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="flex max-w-56 items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => openUrl(task.url)}
                  >
                    <PaperclipIcon className="size-3 shrink-0" />
                    <span className="truncate">{a.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">{items('context')}</ContextMenuContent>
    </ContextMenu>
  )
}

/** Attach to chat · Copy text · Copy link · Open in Odoo: the same in the right-click menu and the ⋯. */
function CommentMenuItems({ kind, task, comment }: { kind: 'context' | 'dropdown'; task: TaskDetail; comment: Comment }) {
  const { Item, Separator } = KINDS[kind]
  const chat = useChatOnScreen()
  // Odoo's own link to a message opens the task on it (18 on); 17 has none.
  const link = task.commentLinks ? `${siteOf(task.url)}/mail/message/${comment.id}` : task.url
  const copy = (text: string, done: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast(done),
      () => toast.error('Could not copy')
    )
  return (
    <>
      {chat && (
        <>
          <Item onSelect={() => attachToChat(commentItem(task, comment))}>
            <PaperclipIcon />
            Attach to chat
          </Item>
          <Separator />
        </>
      )}
      <Item onSelect={() => void copy(plainText(comment.body), 'Text copied')}>
        <CopyIcon />
        Copy text
      </Item>
      <Item onSelect={() => void copy(link, 'Link copied')}>
        <LinkIcon />
        Copy link
      </Item>
      <Item onSelect={() => openUrl(link)}>
        <ExternalLinkIcon />
        Open in Odoo
      </Item>
    </>
  )
}

// ---- history ----

/** "Marco Ruiz moved this from Development to Review · Today, 10:40"; a to-do done keeps what was written then. */
function HistoryLine({ item, marked, site }: { item: Exclude<ActivityItem, Comment>; marked: boolean; site: string }): ReactNode {
  return (
    <div
      ref={marked ? intoView : undefined}
      className={cn('flex items-baseline gap-2.5 text-xs text-muted-foreground', marked && 'rounded-md ring-2 ring-ring ring-offset-4 ring-offset-background')}
    >
      <span className="flex w-6 shrink-0 justify-center self-center">
        <span className="size-1 rounded-full bg-muted-foreground/60" />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="wrap-break-word">
          {item.text} · {said(item.at)}
        </span>
        {item.kind === 'todo-done' && item.body && <Prose html={item.body} site={site} className="text-xs text-muted-foreground" />}
      </span>
    </div>
  )
}
