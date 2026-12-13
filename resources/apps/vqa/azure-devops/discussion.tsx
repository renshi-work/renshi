import { useRef, useState } from 'react'
import {
  Button,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Kbd,
  RichTextEditor,
  Skeleton,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type RichTextMentions
} from '@renshi/ui'
import { attachToChat, AttachToChatMenuItem, draggable, openUrl, useQuery, useStored } from '@renshi/app'
import { format, isToday } from 'date-fns'
import { ArrowDownNarrowWideIcon, ArrowUpNarrowWideIcon, ExternalLinkIcon, LinkIcon, MoreHorizontalIcon, PaperclipIcon } from 'lucide-react'
import { ado, picture } from './data'
import { Html } from './html'
import { commentItem } from './items'
import { asAdoError, PersonMark, Said, Trouble, usePersonName, when } from './parts'
import { useApp, useLast } from './shared'
import type { AdoError, Change, Comment, ItemDetail, Person } from './types'

type Tab = 'discussion' | 'history'
type Order = 'newest' | 'oldest'

/** What is being written, by work item: going to another one and back keeps it. */
const drafts = new Map<number, string>()

/** "Today, 09:12", else as everywhere in the app. */
const said = (at: string) => (isToday(new Date(at)) ? `Today, ${format(new Date(at), 'HH:mm')}` : when(at))

/**
 * A work item's Discussion and History (field changes, newest first). The discussion reads newest first, the box on top
 * and older comments on demand at the end, or oldest first, the box last: a button turns it, kept. `first`: the latest
 * comments, loaded with the page. `?comment=` outlines one.
 */
export function Discussion({
  item,
  first,
  marked,
  reload
}: {
  item: ItemDetail
  first?: { comments: Comment[]; next?: string }
  marked: string | null
  reload: () => void
}) {
  const [chosen, setChosen] = useStored<Tab>('activity', 'discussion')
  const [order, setOrder] = useStored<Order>('discussion-order', 'newest')
  const newest = order === 'newest'
  // A comment the page was opened on is in the discussion, whatever the tab.
  const tab: Tab = marked ? 'discussion' : chosen
  const [older, setOlder] = useState<{ comments: Comment[]; next?: string }>()
  const [loading, setLoading] = useState(false)
  const next = older ? older.next : first?.next
  // Azure DevOps gives them newest first.
  const latest = [...(first?.comments ?? []), ...(older?.comments ?? []).filter((c) => !first?.comments.some((f) => f.id === c.id))]
  const comments = newest ? latest : latest.reverse()

  const loadOlder = async () => {
    setLoading(true)
    try {
      const page = await ado.comments(item, next)
      setOlder((o) => ({ comments: [...(o?.comments ?? []), ...page.comments], next: page.next }))
    } catch (error) {
      toast.error(asAdoError(error).message)
    }
    setLoading(false)
  }

  const more = next && (
    <Button size="sm" variant="ghost" className="self-start text-muted-foreground text-sm" disabled={loading} onClick={() => void loadOlder()}>
      {loading && <Spinner data-icon="inline-start" />}
      Load older comments
    </Button>
  )

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        <h3 className="font-medium text-muted-foreground">Activity</h3>
        {tab === 'discussion' && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-xs" variant="ghost" className="ml-auto text-muted-foreground" aria-label={newest ? 'Newest first' : 'Oldest first'} onClick={() => setOrder(newest ? 'oldest' : 'newest')}>
                {newest ? <ArrowDownNarrowWideIcon /> : <ArrowUpNarrowWideIcon />}
              </Button>
            </TooltipTrigger>
            <TooltipContent className="text-sm">{newest ? 'Newest first' : 'Oldest first'}</TooltipContent>
          </Tooltip>
        )}
        <Tabs value={tab} onValueChange={(v) => setChosen(v as Tab)} className={cn(tab !== 'discussion' && 'ml-auto')}>
          <TabsList>
            <TabsTrigger value="discussion">
              Discussion
            </TabsTrigger>
            <TabsTrigger value="history">
              History
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {tab === 'history' ? (
        <History item={item} />
      ) : (
        <div className="flex flex-col gap-4">
          {newest && <Box item={item} onSent={reload} />}
          {!newest && more}
          {!first && (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-12 w-full" />
            </div>
          )}
          {first && !comments.length && <span className="text-sm text-muted-foreground">No comment yet</span>}
          {comments.map((c) => (
            <CommentRow key={c.id} item={item} comment={c} marked={String(c.id) === marked} />
          ))}
          {newest && more}
          {!newest && <Box item={item} onSent={reload} />}
        </div>
      )}
    </section>
  )
}

function CommentRow({ item, comment, marked }: { item: ItemDetail; comment: Comment; marked: boolean }) {
  const show = usePersonName()
  const [menu, setMenu] = useState(false)
  const shared = commentItem(item, comment)
  const link = `${item.url.split('#')[0]}#${comment.id}`
  const copy = () =>
    void navigator.clipboard.writeText(link).then(
      () => toast.success('Link copied'),
      () => toast.error('Could not copy')
    )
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
            <div className="flex h-5 cursor-grab items-center gap-2 text-sm" {...draggable(shared)}>
              <span className="truncate font-medium" title={comment.who?.name}>
                {comment.who ? show(comment.who) : 'Someone'}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {said(comment.at)}
                {comment.edited && ' (edited)'}
              </span>
              <DropdownMenu open={menu} onOpenChange={setMenu}>
                <DropdownMenuTrigger asChild>
                  <Button size="icon-xs" variant="ghost" aria-label="More" className={cn('ml-auto opacity-0 group-hover/comment:opacity-100 focus-visible:opacity-100', menu && 'opacity-100')}>
                    <MoreHorizontalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <AttachToChatMenuItem object={shared} />
                  <DropdownMenuItem onSelect={copy}>
                    <LinkIcon />
                    Copy link
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => openUrl(link)}>
                    <ExternalLinkIcon />
                    Open in Azure DevOps
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <Html html={comment.html} />
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextMenuItem onSelect={() => attachToChat(shared)}>
          <PaperclipIcon />
          Attach to chat
        </ContextMenuItem>
        <ContextMenuItem onSelect={copy}>
          <LinkIcon />
          Copy link
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The comment box's send shortcut, written as Renshi writes ⌘↵ (Ctrl+Enter off macOS). */
const SEND = /Mac/.test(navigator.userAgent) ? { label: '⌘↵', aria: 'Meta+Enter' } : { label: 'Ctrl+Enter', aria: 'Control+Enter' }

/** How many people the "@" menu lists. */
const MENTIONED = 20

/**
 * The comment box: Renshi's editor, formatted text as the work item's fields (edit.tsx), sent as HTML. "@" picks a
 * person of the project, put there as Azure DevOps' mention (it tells them), one piece in the editor. ⌘↵ sends.
 */
function Box({ item, onSent }: { item: ItemDetail; onSent: () => void }) {
  const show = usePersonName()
  const [html, setHtml] = useState(() => drafts.get(item.id) ?? '')
  // Each comment sent starts a new, empty editor.
  const [sent, setSent] = useState(0)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<AdoError>()
  const { scope = [] } = useApp()
  const keep = (next: string) => {
    setHtml(next)
    if (next) drafts.set(item.id, next)
    else drafts.delete(item.id)
  }
  /** Azure DevOps' mention of someone, named as they read here; a refusal is told (the text stays as typed). */
  const markup = async (person: Person) => {
    try {
      return await ado.mention(person, show(person))
    } catch (e) {
      toast.error(asAdoError(e).message)
      throw e
    }
  }
  // Those the "@" menu last listed, by unique name: what it picks is one of them.
  const listed = useRef(new Map<string, Person>())
  const mentions: RichTextMentions = {
    search: async (text) => {
      const found = await ado.people(item.project, scope, { text }).catch((e: unknown) => {
        throw new Error(asAdoError(e).message)
      })
      const some = found.items.slice(0, MENTIONED)
      listed.current = new Map(some.map((p) => [p.unique, p]))
      return some.map((p) => ({ id: p.unique, label: show(p), detail: p.unique }))
    },
    insert: ({ id }) => {
      const person = listed.current.get(id)
      return person ? markup(person) : Promise.reject(new Error('Not listed'))
    },
    selector: 'a[data-vss-mention]'
  }
  const send = async () => {
    if (!html || busy) return
    setBusy(true)
    setRefused(undefined)
    try {
      await ado.comment(item, html)
      keep('')
      setSent((n) => n + 1)
      onSent()
    } catch (e) {
      setRefused(asAdoError(e))
    }
    setBusy(false)
  }
  return (
    <div className="flex flex-col gap-2">
      <div
        className="rounded-lg border border-input px-3 py-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50"
        // Before the editor, whose ⌘↵ is a line break.
        onKeyDownCapture={(e) => {
          if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
          e.preventDefault()
          e.stopPropagation()
          void send()
        }}
      >
        <RichTextEditor
          key={sent}
          value={html}
          format="html"
          placeholder="Add a comment"
          imageSrc={(src: string) => picture(src).catch(() => src)}
          mentions={mentions}
          // The box's border is where the handle would sit.
          blockHandle={false}
          onChange={keep}
        />
      </div>
      {refused && (
        <div role="alert" className="flex flex-col gap-1 text-sm">
          <span className="text-destructive">{refused.message}</span>
          <Said lines={refused.said} />
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" className="ml-auto text-sm" disabled={busy || !html} aria-keyshortcuts={SEND.aria} onClick={() => void send()}>
          {busy && <Spinner data-icon="inline-start" />}
          Comment
          {!busy && <Kbd>{SEND.label}</Kbd>}
        </Button>
      </div>
    </div>
  )
}

/** Field changes, newest first, a person's changes at one time together. */
function History({ item }: { item: ItemDetail }) {
  const show = usePersonName()
  const changes = useQuery(() => ado.history(item), [item.id, item.rev], { key: 'history' })
  const data = useLast(changes.data, item.id)
  if (changes.error) return <Trouble error={asAdoError(changes.error)} onRetry={changes.reload} />
  if (!data)
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-4 w-48" />
      </div>
    )
  const groups = new Map<string, Change[]>()
  for (const c of data) {
    const key = `${c.at}|${c.who?.id ?? ''}`
    groups.set(key, [...(groups.get(key) ?? []), c])
  }
  const list = [...groups.values()].reverse()
  if (!list.length) return <span className="text-sm text-muted-foreground">No change yet</span>
  return (
    <div className="flex flex-col gap-4">
      {list.map((group) => (
        <div key={group[0].id} className="flex gap-2.5">
          <PersonMark person={group[0].who} className="mt-px size-6" />
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium" title={group[0].who?.name}>
                {group[0].who ? show(group[0].who) : 'Someone'}
              </span>
              <span className="shrink-0 text-muted-foreground">{said(group[0].at)}</span>
            </div>
            {group.map((c) => {
              const from = c.persons?.from ? show(c.persons.from) : c.from
              const to = c.persons?.to ? show(c.persons.to) : c.to
              return (
                <span key={c.id} className="wrap-break-word text-muted-foreground">
                  <span className="text-foreground">{c.field}</span>
                  {from === undefined && to === undefined ? ' changed' : from === undefined ? ` set to ${to}` : to === undefined ? ` cleared (was ${from})` : `: ${from} → ${to}`}
                </span>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
