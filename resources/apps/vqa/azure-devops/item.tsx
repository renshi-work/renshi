import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  AppToolbar,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Kbd,
  Skeleton,
  Tooltip,
  TooltipTrigger
} from '@renshi/ui'
import { attachToChat, draggable, openUrl, setTitle, startSession, useChatOnScreen, useEmbedded, useQuery, useStored } from '@renshi/app'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ExternalLinkIcon,
  FileIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GitPullRequestIcon,
  Maximize2Icon,
  MoreHorizontalIcon,
  PanelRightIcon,
  RocketIcon,
  XIcon
} from 'lucide-react'
import { ado, picture } from './data'
import { Discussion } from './discussion'
import { ToolbarSearch } from './toolbar-search'
import { InlineText, RichField } from './edit'
import { Details, useWrite, type Write } from './fields'
import { itemPath, workItemItem } from './items'
import { shortcutKey } from './listing'
import { writeMarkdown } from './markdown'
import { ItemContextMenu, ItemMenuItems } from './menu'
import { attempt, PersonMark, StateMark, Trouble, TypeMark, type ItemLinkState } from './parts'
import { withItem, type Panel } from './panel'
import { useApp, useGoToItem, useLast } from './shared'
import { AdoError, type Attachment, type DevLink, type DevStatus, type ItemDetail, type ItemRef } from './types'
import { Badge, Button, TooltipContent } from './ui'

/** The work items opened since the app started: one comes back at once, and refreshes quietly. */
const seen = new Map<number, { value: ItemDetail; at: number }>()

/**
 * `/items/:id`: one work item. Previous / next step through the list it was opened from (the link's history state
 * carries it); Esc goes back. `?comment=<id>` outlines that comment.
 */
export function ItemPage() {
  const id = Number(useParams().id)
  const from = (useLocation().state as ItemLinkState)?.list
  return <ItemView id={id} from={from} />
}

/**
 * A work item, as its page or (`panel`) in a view's side panel, beside the list. In the panel, previous / next show
 * the list's next one there, and Esc closes it. A list's own J and K move its highlight, which the panel follows;
 * `stepKeys` (a board, which has none): the panel's J and K step.
 */
export function ItemView({ id, from, panel, stepKeys }: { id: number; from?: NonNullable<ItemLinkState>['list']; panel?: Panel; stepKeys?: boolean }) {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const embedded = useEmbedded()
  const { patched, setFocus } = useApp()
  const [recent, setRecent, recentRead] = useStored<number[]>('recent', [])

  // Kept for the installation's other pages (a view in a session shows it at once), asked again each time.
  const load = useQuery(
    async () => {
      const result = await attempt(() => ado.item(id))
      if (!result.error) seen.set(id, result)
      return { id, error: result.error, result: result.error ? undefined : result }
    },
    [id],
    { key: 'item' }
  )
  const error = load.data?.id === id ? load.data.error : undefined
  const last = error?.kind === 'missing' ? undefined : ((load.data?.id === id ? load.data.result : undefined) ?? seen.get(id))
  const item = last && patched(last.value)
  // Its latest comments, once its project is known; asked again after each change of it.
  const loaded = last?.value
  const comments = useQuery(async () => (loaded?.id === id ? { id, ...(await ado.comments(loaded)) } : undefined), [id, loaded?.rev], { key: 'comments' })
  const shownComments = useLast(comments.data?.id === id ? comments.data : undefined, id)

  useEffect(() => {
    if (!item) return
    setFocus(item.id)
    if (recentRead && recent[0] !== item.id) setRecent([item.id, ...recent.filter((k) => k !== item.id)].slice(0, 20))
    // Once per work item opened: not again when another page of the app opens one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, recentRead])

  // In the panel the page keeps its view's name.
  const inPanel = !!panel
  const title = item ? `#${item.id} ${item.title}` : `#${id}`
  useEffect(() => void (!inPanel && setTitle(title)), [title, inPanel])

  // Stepping replaces the page (no Back step per work item) and keeps the list it came from.
  const index = from ? from.ids.indexOf(id) : -1
  const step = (by: number) => {
    const other = index >= 0 ? from?.ids[index + by] : undefined
    if (!other) return undefined
    return () => {
      setFocus(other)
      if (panel) panel.show(other, from)
      else void navigate(itemPath(other), { replace: true, state: { list: from } })
    }
  }
  const prev = step(-1)
  const next = step(1)
  /** The panel's work item as its page, Back coming to the list with the panel. */
  const expand = () => void navigate(itemPath(id), { state: { list: { name: from?.name ?? '', ids: from?.ids ?? [], path: pathname + withItem(search) } } satisfies ItemLinkState })
  /** The page's work item in the side panel of the view it was opened from, in place of the page. */
  const toPanel = from?.path ? () => void navigate(withItem(from.path!, id), { replace: true, state: { list: from } }) : undefined

  // In Notifications the keys are the list's. A and S hand the work item over as the ⋯'s Attach to chat and Start session.
  const chat = useChatOnScreen()
  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !shortcutKey(e)) return
      if (e.key === 'j' && (!panel || stepKeys)) next?.()
      else if (e.key === 'k' && (!panel || stepKeys)) prev?.()
      else if (e.key === 'Escape') void (panel ? panel.close() : from ? navigate(-1) : navigate('/'))
      else if (e.key === 'a' && item && chat) attachToChat(workItemItem(item, item, shownComments?.comments))
      else if (e.key === 's' && item) void startSession(workItemItem(item, item, shownComments?.comments))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const where = from && `${index + 1} / ${from.ids.length} in ${from.name}`
  const steps = from && index >= 0 && (
    <>
      <Step label="Previous work item" keyName="K" where={where!} onClick={prev}>
        <ChevronUpIcon />
      </Step>
      <Step label="Next work item" keyName="J" where={where!} onClick={next}>
        <ChevronDownIcon />
      </Step>
    </>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <AppToolbar>
        <div className="@container flex min-w-0 flex-1 items-center gap-1.5">
          {steps}
          {item && <Crumb item={item} comments={shownComments?.comments} />}
        </div>
        {item && <Actions item={item} comments={shownComments?.comments} />}
        {panel ? (
          <>
            <Tip label="Open as full page">
              <Button size="icon-sm" variant="ghost" aria-label="Open as full page" onClick={expand}>
                <Maximize2Icon />
              </Button>
            </Tip>
            <Tip label="Close" keyName="Esc">
              <Button size="icon-sm" variant="ghost" aria-label="Close" onClick={panel.close}>
                <XIcon />
              </Button>
            </Tip>
          </>
        ) : (
          <>
            {toPanel && (
              <Tip label="Open in side panel">
                <Button size="icon-sm" variant="ghost" aria-label="Open in side panel" onClick={toPanel}>
                  <PanelRightIcon />
                </Button>
              </Tip>
            )}
            {!embedded && <ToolbarSearch />}
          </>
        )}
      </AppToolbar>
      {item ? (
        <Page
          // Each work item's own editors: what one had typed never shows on the next.
          key={item.id}
          item={item}
          comments={shownComments}
          reload={() => {
            load.reload()
            comments.reload()
          }}
          reloadItem={load.reload}
          trouble={error && <Trouble error={error} stale={last.at} onRetry={load.reload} />}
        />
      ) : error ? (
        <div className="flex flex-1 flex-col p-4">
          <Trouble error={error} onRetry={load.reload} />
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
    </div>
  )
}

/** A toolbar button's name, and its key, shown at once on hover. */
function Tip({ label, keyName, children }: { label: string; keyName?: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>
        {label}
        {keyName && <Kbd className="ml-1.5">{keyName}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

type Comments = Parameters<typeof workItemItem>[2]

/** The toolbar's right side: Open in Azure DevOps (none while a chat is on screen), then the work item's menu, which starts sessions and attaches. */
function Actions({ item, comments }: { item: ItemDetail; comments?: Comments }) {
  const chat = useChatOnScreen()
  return (
    <>
      {!chat && (
        <Button size="icon-sm" variant="ghost" aria-label="Open in Azure DevOps" onClick={() => openUrl(item.url)}>
          <ExternalLinkIcon />
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="More">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <ItemMenuItems item={item} shortcuts comments={comments} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/** Previous / next in the list the work item came from; its tooltip says where in that list this one is. */
function Step({ label, keyName, where, onClick, children }: { label: string; keyName: string; where: string; onClick?: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* A disabled button gets no pointer events: the span keeps the tooltip at the list's ends. */}
        <span className="inline-flex">
          <Button size="icon-sm" variant="ghost" aria-label={label} disabled={!onClick} onClick={onClick}>
            {children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent className="flex flex-col gap-0.5">
        <span>
          {label} <Kbd>{keyName}</Kbd>
        </span>
        <span className="tabular-nums opacity-70">{where}</span>
      </TooltipContent>
    </Tooltip>
  )
}

/** Where it sits and what it is: its project and parent, its type and id, in the toolbar so the id stays in sight. */
function Crumb({ item, comments }: { item: ItemDetail; comments?: Comments }) {
  const go = useGoToItem()
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
      <span className="max-w-40 shrink-0 truncate">{item.project}</span>
      <ChevronRightIcon className="size-3 shrink-0" />
      {item.parentRef && (
        <>
          <button type="button" className="min-w-0 truncate hover:text-foreground" onClick={() => item.parentRef && go(item.parentRef.id)}>
            {item.parentRef.title ?? `#${item.parentRef.id}`}
          </button>
          <ChevronRightIcon className="size-3 shrink-0" />
        </>
      )}
      <ItemContextMenu item={item}>
        {/* The work item itself, dragged onto a chat's message box. */}
        <span className="flex shrink-0 cursor-grab items-center gap-1.5" {...draggable(workItemItem(item, item, comments))}>
          <TypeMark type={item.type} className="size-3.5" />
          {item.type.name}
          <span className="font-mono tabular-nums">{item.id}</span>
        </span>
      </ItemContextMenu>
    </div>
  )
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-2">
    <h3 className="font-medium text-muted-foreground">{title}</h3>
    {children}
  </section>
)

/** The sidebar's width: narrower than this, the page is one column, the sidebar's fields under the title. */
const WIDE = 768

/** Whether the element is at least `width` wide, followed as it changes. */
function useWide(width: number) {
  const [wide, setWide] = useState(true)
  const observer = useRef<ResizeObserver>(undefined)
  const ref = useCallback(
    (el: HTMLElement | null) => {
      observer.current?.disconnect()
      if (!el) return
      observer.current = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= width))
      observer.current.observe(el)
    },
    [width]
  )
  return [wide, ref] as const
}

/**
 * Ordered for someone who must check the work: the title and the texts, the files, the parent, the children and the
 * related work items, then the discussion; the fields in the sidebar. Everything shown is edited in place (edit.tsx, fields.tsx).
 * One column when the pane is narrow: the fields read first under the title (state, assignee, priority, severity,
 * effort, sprint, tags), the development after the related work items, the other fields last, under the activity.
 */
function Page({
  item,
  comments,
  reload,
  reloadItem,
  trouble
}: {
  item: ItemDetail
  comments?: { comments: NonNullable<Comments>; next?: string }
  reload: () => void
  reloadItem: () => void
  trouble?: ReactNode
}) {
  const marked = useSearchParams()[0].get('comment')
  const [wide, measured] = useWide(WIDE)
  const write = useWrite(item, reloadItem)

  return (
    <div ref={measured} className="min-h-0 flex-1">
      <div className={cn('flex h-full', wide ? 'flex-row overflow-hidden' : 'scrollbar-none flex-col overflow-y-auto')}>
        {/* Left of the text, room for the rich text editors' block handle, which sits outside it: + and grip, the grip alone when narrow. */}
        <div className={cn('min-w-0', wide ? 'scrollbar-none flex-1 overflow-y-auto pt-5 pr-7 pb-10 pl-14' : 'py-4 pr-4 pl-8')}>
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {trouble}
            <header className="flex flex-col">
              <InlineText
                label="Title"
                value={item.title}
                className="font-semibold"
                onSave={async (title) => {
                  if (!title.trim()) throw new AdoError('other', 'A work item needs a title')
                  await write.apply(write.fields({ 'System.Title': title.trim() }, { title: title.trim() }))
                }}
              />
            </header>
            {!wide && (
              <div className="border-b pb-5">
                <Details write={write} part="top" />
              </div>
            )}
            {item.texts.map((t) => (
              <RichField
                key={t.ref}
                title={t.name}
                text={t.text}
                markdown={t.format === 'markdown'}
                placeholder={`Add ${t.name.toLowerCase()}`}
                narrow={!wide}
                onSave={async (value) => {
                  const source = t.text && 'markdown' in t.text ? t.text.markdown : { text: '', mentions: [] }
                  const markdown = t.format === 'markdown'
                  const saved = markdown ? writeMarkdown({ ...source, text: value }) : value
                  const text = !value.trim() ? undefined : markdown ? { markdown: { ...source, text: value } } : { html: value }
                  const texts = item.texts.map((x) => (x.ref === t.ref ? { ...x, text } : x))
                  await write.apply(write.fields({ [t.ref]: saved.trim() ? saved : null }, { texts }, markdown ? [t.ref] : []))
                }}
              />
            ))}
            {item.attachments.length > 0 && (
              <Section title="Attachments">
                <Attachments files={item.attachments} />
              </Section>
            )}
            {item.parentRef && (
              <Section title="Parent">
                <div className="flex flex-col overflow-hidden rounded-lg border">
                  <Related ref_={item.parentRef} />
                </div>
              </Section>
            )}
            {item.children.length > 0 && (
              <Section title="Children">
                <div className="flex flex-col divide-y overflow-hidden rounded-lg border">
                  {item.children.map((c) => (
                    <Related key={c.id} ref_={c} />
                  ))}
                </div>
              </Section>
            )}
            {item.related.length > 0 && (
              <Section title="Related">
                <div className="flex flex-col divide-y overflow-hidden rounded-lg border">
                  {item.related.map((r) => (
                    <Related key={`${r.label}${r.id}`} ref_={r} label={r.label} />
                  ))}
                </div>
              </Section>
            )}
            {!wide && item.dev.length > 0 && (
              <Section title="Development">
                <Development links={item.dev} />
              </Section>
            )}
            <Discussion key={item.id} item={item} first={comments} marked={marked} reload={reload} />
            {!wide && (
              <Section title="Details">
                <Details write={write} part="rest" />
              </Section>
            )}
          </div>
        </div>
        {wide && (
          <aside className="scrollbar-none flex w-76 shrink-0 flex-col gap-6 overflow-y-auto border-l px-5 pt-5 pb-7">
            <Panel write={write} />
          </aside>
        )}
      </div>
    </div>
  )
}

/** The parent, a child or a related work item: its type, id, title, state and who has it. */
function Related({ ref_, label }: { ref_: ItemRef; label?: string }) {
  const go = useGoToItem()
  const it = ref_.item
  const row = (
    <button type="button" className="flex h-8 items-center gap-2.5 px-2.5 text-left text-sm hover:bg-muted/50" onClick={() => go(ref_.id)}>
      {it && <TypeMark type={it.type} className="size-3.5" />}
      <span className="shrink-0 font-mono text-muted-foreground tabular-nums">{ref_.id}</span>
      {label && <span className="shrink-0 text-muted-foreground">{label}</span>}
      <span className="truncate">{ref_.title ?? 'Not visible to you'}</span>
      {it && (
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-muted-foreground">
          <StateMark state={it.state} />
          <span className="hidden @md:inline">{it.state.name}</span>
        </span>
      )}
      {it && <PersonMark person={it.assignee} />}
    </button>
  )
  return it ? <ItemContextMenu item={it}>{row}</ItemContextMenu> : row
}

/** The sidebar: the fields (the tags among them), then the development. */
function Panel({ write }: { write: Write }) {
  const { item } = write
  return (
    <>
      <Details write={write} />
      {item.dev.length > 0 && (
        <PanelSection title="Development">
          <Development links={item.dev} />
        </PanelSection>
      )}
    </>
  )
}

const PanelSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-1.5">
    <h3 className="font-medium">{title}</h3>
    {children}
  </section>
)

const DEV_ICONS = { pr: GitPullRequestIcon, commit: GitCommitHorizontalIcon, branch: GitBranchIcon, build: RocketIcon, other: ExternalLinkIcon }
const PR_STATUS: Record<NonNullable<DevStatus['status']>, { label: string; variant: 'info' | 'success' | 'secondary' | 'outline' }> = {
  active: { label: 'Active', variant: 'info' },
  draft: { label: 'Draft', variant: 'outline' },
  completed: { label: 'Completed', variant: 'success' },
  abandoned: { label: 'Abandoned', variant: 'secondary' }
}

/** Branches, commits and pull requests linked to it, with a pull request's status and a commit's message. */
function Development({ links }: { links: DevLink[] }) {
  const statuses = useQuery(() => ado.development(links), [links.map((l) => l.artifact).join()], { key: 'development' })
  return (
    <div className="flex flex-col gap-1">
      {links.map((l) => {
        const Icon = DEV_ICONS[l.kind]
        const status = statuses.data?.[l.artifact]
        const badge = status?.status && PR_STATUS[status.status]
        return (
          <button
            key={l.artifact}
            type="button"
            disabled={!l.url}
            className="flex min-w-0 items-start gap-2 rounded-md py-1 text-left text-sm hover:underline disabled:no-underline"
            onClick={() => l.url && openUrl(l.url)}
          >
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{status?.title ?? l.name}</span>
              <span className="truncate text-muted-foreground">{status?.title ? `${l.label} · ${l.name}` : l.label}</span>
            </span>
            {badge && (
              <Badge variant={badge.variant} className="shrink-0 font-normal">
                {badge.label}
              </Badge>
            )}
          </button>
        )
      })}
    </div>
  )
}

const isPicture = (f: Attachment) => /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name)

/** Files attached to it: pictures shown (fetched signed in), others opened in Azure DevOps. */
function Attachments({ files }: { files: Attachment[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <button
          key={f.id}
          type="button"
          title={f.name}
          className="relative flex h-20 w-28 flex-col overflow-hidden rounded-lg border bg-muted text-muted-foreground hover:text-foreground"
          onClick={() => openUrl(`${f.url}?fileName=${encodeURIComponent(f.name)}&download=false`)}
        >
          <span className="flex min-h-0 flex-1 items-center justify-center self-stretch">{isPicture(f) ? <Thumb file={f} /> : <FileIcon className="size-5" />}</span>
          <span className="w-full truncate px-2 py-1 text-left">{f.name}</span>
        </button>
      ))}
    </div>
  )
}

function Thumb({ file }: { file: Attachment }) {
  const shown = useQuery(() => picture(file.url), [file.url], { key: 'picture', fresh: 30 * 60_000 })
  if (shown.data) return <img src={shown.data} alt={file.name} className={cn('size-full object-cover')} />
  return shown.loading ? <Skeleton className="size-full rounded-none" /> : <FileIcon className="size-5" />
}
