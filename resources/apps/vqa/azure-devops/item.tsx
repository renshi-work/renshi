import { useEffect, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  AppToolbar,
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton,
  toast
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
  MoreHorizontalIcon,
  PaperclipIcon,
  PlayIcon,
  PlusIcon,
  RocketIcon,
  XIcon
} from 'lucide-react'
import { ado, fits, picture } from './data'
import { Discussion } from './discussion'
import { Html } from './html'
import { itemPath, workItemItem } from './items'
import { shortcutKey } from './listing'
import { ItemContextMenu, ItemMenuItems } from './menu'
import { attempt, Picker, PersonMark, sayRefused, StateMark, Trouble, TypeMark, usePersonName, when, type ItemLinkState } from './parts'
import { useSearch } from './search'
import { SessionsSection } from './sessions'
import { undoable, useApp } from './shared'
import { StateButton } from './states'
import type { Attachment, DevLink, DevStatus, ItemDetail, ItemRef, Person } from './types'

/** What Start session offers, by kind of work item: its name, and the words after the work item in the message. */
const STARTS = {
  bug: [
    ['Verify the fix', 'Verify that this is fixed on the test environment, following its repro steps.'],
    ['Reproduce it', 'Reproduce this bug and record what you see.'],
    ['Write a test for it', 'Write an automated test that fails while this bug exists.']
  ],
  other: [
    ['Test it', 'Test this against its acceptance criteria and report each one.'],
    ['Write test cases', 'Draft test cases for this from its acceptance criteria.'],
    ['Review the criteria', 'Review its acceptance criteria: what is missing or cannot be tested?']
  ]
}

/** The work items opened since the app started: one comes back at once, and refreshes quietly. */
const seen = new Map<number, { value: ItemDetail; at: number }>()

/**
 * `/items/:id`: one work item. Previous / next step through the list it was opened from (the link's history state
 * carries it); Esc goes back. `?comment=<id>` outlines that comment.
 */
export function ItemPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const embedded = useEmbedded()
  const from = (useLocation().state as ItemLinkState)?.list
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
  const shownComments = comments.data?.id === id ? comments.data : undefined

  useEffect(() => {
    if (!item) return
    setFocus(item.id)
    if (recentRead && recent[0] !== item.id) setRecent([item.id, ...recent.filter((k) => k !== item.id)].slice(0, 20))
    // Once per work item opened: not again when another page of the app opens one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, recentRead])

  const title = item ? `#${item.id} ${item.title}` : `#${id}`
  useEffect(() => void setTitle(title), [title])

  // Stepping replaces the page (no Back step per work item) and keeps the list it came from.
  const index = from ? from.ids.indexOf(id) : -1
  const step = (by: number) => {
    const other = index >= 0 ? from?.ids[index + by] : undefined
    return other ? () => void navigate(itemPath(other), { replace: true, state: { list: from } }) : undefined
  }
  const prev = step(-1)
  const next = step(1)

  // In Notifications the keys are the list's.
  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !shortcutKey(e)) return
      if (e.key === 'j') next?.()
      else if (e.key === 'k') prev?.()
      else if (e.key === 'Escape') void (from ? navigate(-1) : navigate('/'))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppToolbar>
        <div className="@container flex min-w-0 flex-1 items-center gap-1.5">
          {from && index >= 0 && (
            <>
              <Button size="icon-sm" variant="ghost" aria-label="Previous work item" disabled={!prev} onClick={prev}>
                <ChevronUpIcon />
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Next work item" disabled={!next} onClick={next}>
                <ChevronDownIcon />
              </Button>
            </>
          )}
          {item && <Crumb item={item} comments={shownComments?.comments} />}
          {from && index >= 0 && (
            <span className="ml-auto hidden shrink-0 pl-2 text-xs text-muted-foreground tabular-nums @lg:inline">
              {index + 1} / {from.ids.length} in {from.name}
            </span>
          )}
        </div>
        {item && <Actions item={item} comments={shownComments?.comments} />}
      </AppToolbar>
      {item ? (
        <Page
          item={item}
          comments={shownComments}
          reload={() => {
            load.reload()
            comments.reload()
          }}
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

type Comments = Parameters<typeof workItemItem>[2]

/** The toolbar's right side: hand the work item to an agent, then the rest, in its menu. */
function Actions({ item, comments }: { item: ItemDetail; comments?: Comments }) {
  const chat = useChatOnScreen()
  const shared = workItemItem(item, item, comments)
  return (
    <>
      {chat ? (
        <Button size="sm" onClick={() => attachToChat(shared)}>
          <PaperclipIcon data-icon="inline-start" />
          Attach to chat
        </Button>
      ) : (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <PlayIcon data-icon="inline-start" />
                Start session
                <ChevronDownIcon data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>New session on #{item.id}</DropdownMenuLabel>
              {STARTS[item.type.kind === 'bug' ? 'bug' : 'other'].map(([name, prompt]) => (
                <DropdownMenuItem key={name} onSelect={() => void startSession(shared, { prompt })}>
                  <PlayIcon />
                  {name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void startSession(shared)}>
                <PlusIcon />
                Just open a session
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="icon-sm" variant="ghost" aria-label="Open in Azure DevOps" onClick={() => openUrl(item.url)}>
            <ExternalLinkIcon />
          </Button>
        </>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="More">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <ItemMenuItems item={item} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/** Where it sits and what it is: its project and parent, its type and id, in the toolbar so the id stays in sight. */
function Crumb({ item, comments }: { item: ItemDetail; comments?: Comments }) {
  const navigate = useNavigate()
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span className="max-w-40 shrink-0 truncate">{item.project}</span>
      <ChevronRightIcon className="size-3 shrink-0" />
      {item.parentRef && (
        <>
          <button type="button" className="min-w-0 truncate hover:text-foreground" onClick={() => item.parentRef && void navigate(itemPath(item.parentRef.id))}>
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
    <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
    {children}
  </section>
)

/** Ordered for someone who must check the work. One column when the pane is narrow. */
function Page({ item, comments, reload, trouble }: { item: ItemDetail; comments?: { comments: NonNullable<Comments>; next?: string }; reload: () => void; trouble?: ReactNode }) {
  const marked = useSearchParams()[0].get('comment')
  const linked = useApp().sessions.get(String(item.id)) ?? []
  const { brief, description, attachments } = item

  return (
    <div className="@container min-h-0 flex-1">
      <div className="flex h-full flex-col overflow-y-auto @3xl:flex-row @3xl:overflow-hidden">
        <div className="min-w-0 p-4 @3xl:flex-1 @3xl:overflow-y-auto @3xl:px-7 @3xl:pt-5 @3xl:pb-10">
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {trouble}
            <header className="flex flex-col gap-2">
              <ItemContextMenu item={item}>
                <h2 className="self-start text-base font-semibold wrap-break-word">{item.title}</h2>
              </ItemContextMenu>
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-muted-foreground">
                <StateButton item={item} />
                <Assignee item={item} />
                {item.priority !== undefined && <span>Priority {item.priority}</span>}
                {item.severity && <span>{item.severity}</span>}
              </div>
            </header>
            {brief && (
              <Section title={brief.kind === 'criteria' ? 'Acceptance criteria' : 'Repro steps'}>
                {brief.html ? <Html html={brief.html} /> : <span className="text-sm text-muted-foreground">No repro steps</span>}
                {brief.info && (
                  <div className="flex flex-col gap-1 pt-1">
                    <span className="text-xs text-muted-foreground">System info</span>
                    <Html html={brief.info} />
                  </div>
                )}
              </Section>
            )}
            {(description || !brief) && <Section title="Description">{description ? <Html html={description} /> : <span className="text-sm text-muted-foreground">No description</span>}</Section>}
            {attachments.length > 0 && (
              <Section title="Attachments">
                <Attachments files={attachments} />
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
            <Discussion key={item.id} item={item} first={comments} marked={marked} reload={reload} />
          </div>
        </div>
        <aside className="flex flex-col gap-6 border-t px-4 pt-5 pb-7 @3xl:w-76 @3xl:shrink-0 @3xl:overflow-y-auto @3xl:border-t-0 @3xl:border-l @3xl:px-5">
          <SessionsSection item={item} linked={linked} />
          <Panel item={item} />
        </aside>
      </div>
    </div>
  )
}

/** Who has it: a click picks another of the project's people, or no one. */
function Assignee({ item }: { item: ItemDetail }) {
  const { me, patch, scope = [] } = useApp()
  const show = usePersonName()
  const { found, error, search } = useSearch(`people:${item.project}:${JSON.stringify(scope)}`, (ask) => ado.people(item.project, scope, ask), { lazy: true })
  const typed = search.text.trim()
  // Me first, then who has it now (both while they match what was typed), then the people Azure DevOps found.
  const ours = [...(me ? [me] : []), ...(item.assignee ? [item.assignee] : [])].filter((p) => fits(typed, p.name, p.unique))
  const all = [...new Map([...ours, ...(found?.items ?? [])].map((p) => [p.unique.toLowerCase(), p])).values()]
  const assign = (unique: string) => {
    const to = unique === 'none' ? null : (all.find((p) => p.unique === unique) ?? null)
    const was = item.assignee
    if ((to?.id ?? null) === (was?.id ?? null)) return
    patch(item.id, { assignee: to })
    ado.assign(item, to).then(
      () =>
        undoable(to ? `#${item.id} assigned to ${to.id === me?.id ? 'you' : show(to.name)}` : `#${item.id} is unassigned`, async () => {
          patch(item.id, { assignee: was })
          await ado.assign(item, was)
        }),
      (error: unknown) => {
        patch(item.id, { assignee: was })
        const said = sayRefused(error)
        toast.error(said.message, { description: said.description })
      }
    )
  }
  return (
    <Picker
      options={[
        ...all.map((p) => ({ value: p.unique, label: p.id === me?.id ? `${show(p.name)} (me)` : show(p.name), icon: <PersonMark person={p} /> })),
        ...(fits(typed, 'Unassigned', 'No one') ? [{ value: 'none', label: 'Unassigned', icon: <PersonMark person={null} /> }] : [])
      ]}
      value={item.assignee ? [item.assignee.unique] : ['none']}
      onChange={([v]) => v && assign(v)}
      search={search}
      error={error}
      placeholder="Assign to…"
    >
      <Button size="sm" variant="ghost" className="-ml-1 font-normal text-muted-foreground">
        <PersonMark person={item.assignee} />
        <span className="max-w-48 truncate" title={item.assignee?.name}>
          {item.assignee ? show(item.assignee.name) : 'Unassigned'}
        </span>
      </Button>
    </Picker>
  )
}

/** A child or a related work item: its type, id, title, state and who has it. */
function Related({ ref_, label }: { ref_: ItemRef; label?: string }) {
  const navigate = useNavigate()
  const it = ref_.item
  const row = (
    <button type="button" className="flex h-8 items-center gap-2.5 px-2.5 text-left text-sm hover:bg-muted/50" onClick={() => void navigate(itemPath(ref_.id))}>
      {it && <TypeMark type={it.type} className="size-3.5" />}
      <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{ref_.id}</span>
      {label && <span className="shrink-0 text-xs text-muted-foreground">{label}</span>}
      <span className="truncate">{ref_.title ?? 'Not visible to you'}</span>
      {it && (
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <StateMark state={it.state} />
          <span className="hidden @md:inline">{it.state.name}</span>
        </span>
      )}
      {it && <PersonMark person={it.assignee} />}
    </button>
  )
  return it ? <ItemContextMenu item={it}>{row}</ItemContextMenu> : row
}

type Row = { name: string; value: ReactNode }

/** The fields that hold a value, label on the left, then the links and the development. Dates are one quiet line at the bottom. */
function Panel({ item }: { item: ItemDetail }) {
  const navigate = useNavigate()
  const details = ([
    item.effort !== undefined && { name: 'Effort', value: item.effort },
    { name: 'Area', value: item.area },
    { name: 'Iteration', value: item.iteration },
    item.createdBy && { name: 'Created by', value: <Who person={item.createdBy} /> },
    item.parentRef && {
      name: 'Parent',
      value: (
        <button type="button" className="text-left hover:underline" onClick={() => item.parentRef && void navigate(itemPath(item.parentRef.id))}>
          {item.parentRef.title ?? `#${item.parentRef.id}`}
        </button>
      )
    },
    ...item.fields.map((f) => ({ name: f.name, value: f.person ? <Who person={f.person} /> : f.value }))
  ] as (Row | false | null | undefined)[]).filter((r): r is Row => !!r)

  return (
    <>
      <PanelSection title="Details">
        <Rows rows={details} />
      </PanelSection>
      <PanelSection title="Tags">
        <Tags item={item} />
      </PanelSection>
      {item.related.length > 0 && (
        <PanelSection title="Related">
          <div className="flex flex-col divide-y overflow-hidden rounded-lg border">
            {item.related.map((r) => (
              <Related key={`${r.label}${r.id}`} ref_={r} label={r.label} />
            ))}
          </div>
        </PanelSection>
      )}
      {item.dev.length > 0 && (
        <PanelSection title="Development">
          <Development links={item.dev} />
        </PanelSection>
      )}
      <div className="flex flex-col gap-2 border-t pt-3.5 text-xs text-muted-foreground">
        <span>
          Created {when(item.created)} · Updated {when(item.changed)}
        </span>
      </div>
    </>
  )
}

const PanelSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-1.5">
    <h3 className="text-xs font-medium">{title}</h3>
    {children}
  </section>
)

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl className="flex flex-col text-sm">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-3 py-1.5">
          <dt className="w-26 shrink-0 wrap-break-word text-muted-foreground">{r.name}</dt>
          <dd className="max-h-40 min-w-0 flex-1 overflow-y-auto wrap-anywhere whitespace-pre-line">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Who({ person }: { person: Person }) {
  const show = usePersonName()
  return (
    <span className="inline-flex items-center gap-2" title={person.name}>
      <PersonMark person={person} />
      {show(person.name)}
    </span>
  )
}

/** The row that adds what was typed as a new tag. */
const NEW_TAG = '\u0000new'

/** The tags as chips: × takes one off, + adds one of the project's, or a new one. */
function Tags({ item }: { item: ItemDetail }) {
  const { patch } = useApp()
  const { found, error, search } = useSearch(`tags:${item.project}`, (ask) => ado.tags(item.project, ask), { lazy: true })
  const set = (tags: string[], said: string) => {
    const was = item.tags
    patch(item.id, { tags })
    ado.setTags(item, tags).then(
      () =>
        undoable(said, async () => {
          patch(item.id, { tags: was })
          await ado.setTags(item, was)
        }),
      (error: unknown) => {
        patch(item.id, { tags: was })
        const e = sayRefused(error)
        toast.error(e.message, { description: e.description })
      }
    )
  }
  const typed = search.text.trim().replace(/;/g, ',')
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const has = (tag: string) => item.tags.some((t) => same(t, tag))
  const add = (tag: string) => {
    if (tag && !has(tag)) set([...item.tags, tag], `Tagged ${tag}`)
  }
  // The project's tag of that name first, whatever its case: "frontend" picks "Frontend" rather than adding another.
  const existing = (found?.items ?? []).filter((t) => !has(t)).sort((a, b) => Number(same(b, typed)) - Number(same(a, typed)))
  const isNew = !!typed && !has(typed) && !(found?.items ?? []).some((t) => same(t, typed))
  return (
    <div className="flex flex-wrap items-center gap-1">
      {item.tags.map((t) => (
        <Badge key={t} variant="secondary" className="gap-0.5 pr-0.5 font-normal">
          {t}
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Remove ${t}`}
            className="size-4"
            onClick={() =>
              set(
                item.tags.filter((x) => x !== t),
                `Removed ${t}`
              )
            }
          >
            <XIcon className="size-3" />
          </Button>
        </Badge>
      ))}
      <Picker
        options={[...(isNew ? [{ value: NEW_TAG, label: `Add “${typed}”`, icon: <PlusIcon /> }] : []), ...existing.map((t) => ({ value: t, label: t }))]}
        value={[]}
        onChange={([v]) => v && add(v === NEW_TAG ? typed : v)}
        search={search}
        error={error}
        placeholder="Find or add a tag"
      >
        <Button size="xs" variant="ghost" className="font-normal text-muted-foreground">
          <PlusIcon data-icon="inline-start" />
          Add tag
        </Button>
      </Picker>
    </div>
  )
}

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
              <span className="truncate text-xs text-muted-foreground">{status?.title ? `${l.label} · ${l.name}` : l.label}</span>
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
          className="relative flex h-20 w-28 flex-col overflow-hidden rounded-lg border bg-muted text-xs text-muted-foreground hover:text-foreground"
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
